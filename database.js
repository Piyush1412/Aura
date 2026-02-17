/**
 * AURA Platform - Database Configuration
 * MySQL connection pooling with prepared statements
 * @module config/database
 */

const mysql = require('mysql2/promise');
const logger = require('./logger');

// Database configuration
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT, 10) || 3306,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  
  // Connection pooling
  connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT, 10) || 20,
  queueLimit: parseInt(process.env.DB_QUEUE_LIMIT, 10) || 0,
  acquireTimeout: parseInt(process.env.DB_ACQUIRE_TIMEOUT, 10) || 60000,
  timeout: parseInt(process.env.DB_TIMEOUT, 10) || 60000,
  
  // Connection handling
  waitForConnections: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  
  // SSL Configuration (production)
  ssl: process.env.DB_SSL_ENABLED === 'true' ? {
    ca: process.env.DB_SSL_CA_PATH ? require('fs').readFileSync(process.env.DB_SSL_CA_PATH) : undefined,
    key: process.env.DB_SSL_KEY_PATH ? require('fs').readFileSync(process.env.DB_SSL_KEY_PATH) : undefined,
    cert: process.env.DB_SSL_CERT_PATH ? require('fs').readFileSync(process.env.DB_SSL_CERT_PATH) : undefined,
    rejectUnauthorized: true
  } : false,
  
  // Additional options
  multipleStatements: false, // Security: disable multiple statements
  dateStrings: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
  
  // Connection lifecycle hooks
  beforeConnect: async (config) => {
    logger.debug('Establishing new database connection');
  }
};

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Pool event handlers
pool.on('acquire', (connection) => {
  logger.debug(`Connection ${connection.threadId} acquired`);
});

pool.on('enqueue', () => {
  logger.debug('Waiting for available connection slot');
});

pool.on('release', (connection) => {
  logger.debug(`Connection ${connection.threadId} released`);
});

pool.on('error', (err) => {
  logger.error('Unexpected database pool error:', err);
});

/**
 * Get connection from pool
 * @returns {Promise<mysql.Connection>} Database connection
 */
const getConnection = async () => {
  try {
    return await pool.getConnection();
  } catch (error) {
    logger.error('Failed to get database connection:', error);
    throw new Error('DATABASE_CONNECTION_ERROR');
  }
};

/**
 * Execute query with prepared statement (SQL Injection prevention)
 * @param {string} sql - SQL query with ? placeholders
 * @param {Array} params - Query parameters
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Query results
 */
const query = async (sql, params = [], options = {}) => {
  let connection;
  try {
    connection = await getConnection();
    
    // Always use prepared statements
    const [results] = await connection.execute(sql, params, options);
    
    return results;
  } catch (error) {
    logger.error('Query execution error:', { 
      sql: sql.substring(0, 200), 
      error: error.message,
      code: error.code 
    });
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

/**
 * Execute transaction with multiple queries
 * @param {Function} callback - Async function receiving connection
 * @returns {Promise<any>} Transaction result
 */
const transaction = async (callback) => {
  let connection;
  try {
    connection = await getConnection();
    await connection.beginTransaction();
    
    const result = await callback(connection);
    
    await connection.commit();
    return result;
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    logger.error('Transaction failed:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

/**
 * Execute batch insert with chunked processing
 * @param {string} table - Table name
 * @param {Array<Object>} records - Records to insert
 * @param {number} chunkSize - Records per batch
 * @returns {Promise<Object>} Insert results
 */
const batchInsert = async (table, records, chunkSize = 1000) => {
  if (!records || records.length === 0) {
    return { affectedRows: 0 };
  }
  
  const columns = Object.keys(records[0]);
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
  
  let totalAffected = 0;
  
  return transaction(async (connection) => {
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      
      for (const record of chunk) {
        const values = columns.map(col => record[col]);
        const [result] = await connection.execute(sql, values);
        totalAffected += result.affectedRows;
      }
      
      logger.debug(`Batch insert progress: ${Math.min(i + chunkSize, records.length)}/${records.length}`);
    }
    
    return { affectedRows: totalAffected };
  });
};

/**
 * Check database health
 * @returns {Promise<Object>} Health status
 */
const healthCheck = async () => {
  try {
    const start = Date.now();
    await query('SELECT 1');
    const latency = Date.now() - start;
    
    const [poolStatus] = await pool.query('SHOW STATUS LIKE \'Threads_%\'');
    
    return {
      status: 'healthy',
      latency: `${latency}ms`,
      pool: {
        totalConnections: pool._allConnections?.length || 0,
        freeConnections: pool._freeConnections?.length || 0,
        queuedConnections: pool._connectionQueue?.length || 0
      },
      threads: poolStatus.reduce((acc, row) => {
        acc[row.Variable_name] = row.Value;
        return acc;
      }, {})
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message
    };
  }
};

/**
 * Close all pool connections
 * @returns {Promise<void>}
 */
const closePool = async () => {
  await pool.end();
  logger.info('Database pool closed');
};

/**
 * Build WHERE clause with parameterized conditions
 * @param {Object} conditions - Field-value pairs
 * @returns {Object} { clause: string, params: Array }
 */
const buildWhereClause = (conditions) => {
  const clauses = [];
  const params = [];
  
  Object.entries(conditions).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      if (Array.isArray(value)) {
        clauses.push(`${key} IN (${value.map(() => '?').join(', ')})`);
        params.push(...value);
      } else if (typeof value === 'object' && value.operator) {
        // Support for operators: gt, gte, lt, lte, ne, like
        const opMap = {
          gt: '>',
          gte: '>=',
          lt: '<',
          lte: '<=',
          ne: '!=',
          like: 'LIKE'
        };
        clauses.push(`${key} ${opMap[value.operator]} ?`);
        params.push(value.value);
      } else {
        clauses.push(`${key} = ?`);
        params.push(value);
      }
    }
  });
  
  return {
    clause: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
};

module.exports = {
  pool,
  getConnection,
  query,
  transaction,
  batchInsert,
  healthCheck,
  closePool,
  buildWhereClause
};
