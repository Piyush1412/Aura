# AURA Platform - Multi-Vendor E-Commerce System

A production-ready, multi-vendor e-commerce platform built with military-grade security, real-time capabilities, and a cinematic user experience.

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Tech Stack](#tech-stack)
- [Security Features](#security-features)
- [Project Structure](#project-structure)
- [Installation & Setup](#installation--setup)
- [Database Schema](#database-schema)
- [API Documentation](#api-documentation)
- [Data Ingestion](#data-ingestion)
- [Deployment](#deployment)
- [Environment Variables](#environment-variables)

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT LAYER                             │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │   Next.js   │  │Tailwind CSS │  │   Framer Motion         │  │
│  │   (React)   │  │  (Styling)  │  │   (Animations)          │  │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ HTTPS/WSS
┌─────────────────────────────────────────────────────────────────┐
│                        API GATEWAY                               │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │  Express.js + Security Middleware (Helmet, Rate Limit)  │    │
│  │  - JWT Authentication (HttpOnly Cookies)                │    │
│  │  - CSRF Protection                                      │    │
│  │  - Input Sanitization (DOMPurify)                       │    │
│  │  - SQL Injection Prevention (Parameterized Queries)     │    │
│  └─────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    MICROSERVICES MODULES                         │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐           │
│  │  Auth    │ │ Products │ │  Orders  │ │ Payments │           │
│  │  Service │ │  Service │ │  Service │ │  Service │           │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘           │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐           │
│  │ Vendors  │ │ Delivery │ │  Admin   │ │Analytics │           │
│  │  Service │ │  Service │ │  Service │ │  Service │           │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘           │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      DATA LAYER                                  │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │   MySQL     │  │   Redis     │  │   File Storage (S3)     │  │
│  │ (Primary DB)│  │  (Cache)    │  │   (Images/Assets)       │  │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Tech Stack

### Frontend
- **Framework**: Next.js 14 (React 18)
- **Styling**: Tailwind CSS 3.4
- **Animations**: Framer Motion + Three.js
- **State Management**: Zustand
- **Data Fetching**: React Query
- **Forms**: React Hook Form

### Backend
- **Runtime**: Node.js 18+
- **Framework**: Express.js 4.18
- **Database**: MySQL 8.0 (with connection pooling)
- **Cache**: Redis 7.0
- **Authentication**: JWT (HttpOnly cookies) + bcrypt
- **Encryption**: AES-256-GCM for PII

### External APIs
- **Payments**: Google Pay Web API + Stripe
- **Maps**: Google Maps API (delivery tracking)
- **Storage**: AWS S3
- **Email**: SendGrid SMTP

## Security Features

### OWASP Top 10 Compliance

| Threat | Mitigation |
|--------|-----------|
| Injection | Parameterized queries, prepared statements |
| Broken Authentication | bcrypt (12 rounds), HttpOnly JWT cookies, 2FA |
| Sensitive Data Exposure | AES-256 encryption for PII, TLS 1.3 |
| XML External Entities | JSON-only API, no XML parsing |
| Broken Access Control | RBAC with role/permission matrix |
| Security Misconfiguration | Helmet headers, CSP, environment-based config |
| XSS | DOMPurify sanitization, CSP headers |
| Insecure Deserialization | JSON.parse with validation only |
| Using Components with Known Vulnerabilities | Automated dependency scanning |
| Insufficient Logging | Comprehensive audit logging |

### Additional Security Measures
- **Rate Limiting**: 100 req/15min (general), 5 req/15min (auth)
- **Brute Force Protection**: Account lockout after 5 failed attempts
- **CSRF Tokens**: Double-submit cookie pattern
- **Content Security Policy**: Strict CSP with nonce
- **Security Headers**: HSTS, X-Frame-Options, X-Content-Type-Options

## Project Structure

```
aura-platform/
├── database/
│   └── schema.sql              # Complete MySQL schema
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   ├── database.js     # Connection pooling
│   │   │   └── logger.js       # Winston logging
│   │   ├── controllers/        # Route controllers
│   │   ├── middleware/
│   │   │   ├── auth.js         # JWT & RBAC
│   │   │   └── security.js     # Security middleware
│   │   ├── models/             # Data models
│   │   ├── routes/
│   │   │   ├── auth.js         # Authentication routes
│   │   │   ├── products.js     # Product routes
│   │   │   ├── orders.js       # Order management
│   │   │   ├── vendors.js      # Vendor dashboard
│   │   │   ├── deliveries.js   # Delivery partner routes
│   │   │   ├── admin.js        # Admin routes
│   │   │   ├── payments.js     # Payment processing
│   │   │   ├── analytics.js    # Analytics routes
│   │   │   └── users.js        # User profile routes
│   │   ├── utils/
│   │   │   ├── encryption.js   # AES-256 utilities
│   │   │   └── jwt.js          # JWT utilities
│   │   └── server.js           # Express entry point
│   ├── .env.example            # Environment template
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── app/                # Next.js app router
│   │   ├── components/
│   │   │   ├── AuraIntro.tsx   # Cinematic intro animation
│   │   │   ├── Navbar.tsx
│   │   │   ├── Hero.tsx
│   │   │   ├── FeaturedProducts.tsx  # 3D card effects
│   │   │   ├── Categories.tsx
│   │   │   ├── VendorShowcase.tsx
│   │   │   └── Footer.tsx
│   │   ├── lib/                # Utilities
│   │   └── styles/
│   │       └── globals.css
│   ├── package.json
│   └── tailwind.config.ts
└── data-ingestion/
    ├── csv_importer.py         # 300+ CSV processor
    └── requirements.txt
```

## Installation & Setup

### Prerequisites
- Node.js 18+
- Python 3.8+
- MySQL 8.0+
- Redis 7.0+

### 1. Database Setup

```bash
# Create database
mysql -u root -p -e "CREATE DATABASE aura_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# Import schema
mysql -u root -p aura_platform < database/schema.sql
```

### 2. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your credentials

# Start development server
npm run dev
```

### 3. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

### 4. Data Ingestion (Optional)

```bash
cd data-ingestion

# Install Python dependencies
pip install -r requirements.txt

# Run importer
python csv_importer.py \
  --csv-dir /path/to/csv/files \
  --db-name aura_platform \
  --db-user root \
  --db-password your_password \
  --chunk-size 1000
```

## Database Schema

### Core Tables

| Table | Description |
|-------|-------------|
| `roles` | RBAC role definitions |
| `users` | User accounts with encrypted PII |
| `vendors` | Vendor profiles and approval status |
| `delivery_partners` | Delivery partner profiles |
| `customers` | Customer profiles |
| `categories` | Product categories (nested set) |
| `products` | Product catalog |
| `product_variants` | Product variants (size, color) |
| `orders` | Order records |
| `order_items` | Order line items |
| `deliveries` | Delivery assignments |
| `payment_transactions` | Payment records |

### Key Indexes

- `users.email_hash` - For login lookups
- `products.vendor_id` - Vendor product queries
- `products.category_id` - Category filtering
- `orders.customer_id` - Customer order history
- `deliveries.delivery_partner_id` - Partner assignments

## API Documentation

### Authentication Endpoints

```
POST   /api/v1/auth/register
POST   /api/v1/auth/login
POST   /api/v1/auth/refresh
POST   /api/v1/auth/logout
POST   /api/v1/auth/2fa/setup
POST   /api/v1/auth/2fa/verify
```

### Product Endpoints

```
GET    /api/v1/products              # List products (public)
GET    /api/v1/products/:slug        # Product details (public)
POST   /api/v1/products              # Create product (vendor)
PUT    /api/v1/products/:id          # Update product (vendor)
DELETE /api/v1/products/:id          # Delete product (vendor)
```

### Order Endpoints

```
POST   /api/v1/orders                # Create order (customer)
GET    /api/v1/orders/my-orders      # Customer orders
GET    /api/v1/orders/:orderNumber   # Order details
POST   /api/v1/orders/:id/cancel     # Cancel order
```

### Payment Endpoints

```
GET    /api/v1/payments/google-pay-config
POST   /api/v1/payments/process
POST   /api/v1/payments/refund
POST   /api/v1/payments/webhooks/stripe
```

## Data Ingestion

The Python CSV importer handles:
- **Chunked Processing**: 1000 rows per batch to prevent memory overflow
- **Data Cleaning**: Type conversion, null handling, validation
- **Duplicate Detection**: SKU-based duplicate skipping
- **Auto-Category Creation**: Creates categories on-the-fly
- **Auto-Vendor Creation**: Creates vendor profiles for new brands
- **Progress Tracking**: Real-time progress with tqdm

### Usage

```bash
python csv_importer.py \
  --csv-dir ./data/products \
  --db-host localhost \
  --db-port 3306 \
  --db-name aura_platform \
  --db-user aura_app \
  --db-password secure_password \
  --chunk-size 1000 \
  --workers 4
```

### Column Mapping

The importer automatically maps common column variations:

| Standard | Accepted Variations |
|----------|-------------------|
| name | name, product_name, title |
| price | price, base_price, cost, unit_price |
| category | category, category_name, department |
| brand | brand, vendor, seller, manufacturer |
| stock | stock, quantity, inventory, qty |

## Deployment

### Docker (Recommended)

```bash
# Build images
docker-compose build

# Start services
docker-compose up -d

# Run migrations
docker-compose exec backend npm run migrate
```

### Production Checklist

- [ ] Change all default passwords
- [ ] Enable SSL/TLS certificates
- [ ] Configure firewall rules
- [ ] Set up log rotation
- [ ] Enable database backups
- [ ] Configure monitoring (Sentry)
- [ ] Set up CI/CD pipeline
- [ ] Run security audit (`npm audit`)

## Environment Variables

### Backend (.env)

```env
# Application
NODE_ENV=production
PORT=5000
API_PREFIX=/api/v1

# Database
DB_HOST=localhost
DB_PORT=3306
DB_NAME=aura_platform
DB_USER=aura_app_user
DB_PASSWORD=secure_password
DB_CONNECTION_LIMIT=20

# Security
JWT_ACCESS_SECRET=random_64_char_string
JWT_REFRESH_SECRET=another_random_64_char_string
AES_ENCRYPTION_KEY=base64_32_byte_key
BCRYPT_SALT_ROUNDS=12

# External APIs
GOOGLE_MAPS_API_KEY=your_key
GOOGLE_PAY_MERCHANT_ID=your_merchant_id
STRIPE_SECRET_KEY=sk_live_...
AWS_S3_BUCKET_NAME=aura-assets

# Email
SMTP_HOST=smtp.sendgrid.net
SMTP_PASS=sendgrid_api_key
```

## License

Proprietary - AURA Platform Engineering Team

## Support

For technical support, contact: support@aura-marketplace.com
