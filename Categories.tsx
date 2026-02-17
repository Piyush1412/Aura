'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

interface Category {
  id: number;
  name: string;
  description: string;
  productCount: number;
  color: string;
  icon: string;
}

const categories: Category[] = [
  {
    id: 1,
    name: 'Electronics',
    description: 'Cutting-edge gadgets and devices',
    productCount: 12500,
    color: 'from-neon-blue to-blue-600',
    icon: '💻',
  },
  {
    id: 2,
    name: 'Fashion',
    description: 'Trendy apparel and accessories',
    productCount: 8900,
    color: 'from-neon-pink to-pink-600',
    icon: '👕',
  },
  {
    id: 3,
    name: 'Home & Living',
    description: 'Modern furniture and decor',
    productCount: 6700,
    color: 'from-neon-purple to-purple-600',
    icon: '🏠',
  },
  {
    id: 4,
    name: 'Sports',
    description: 'Equipment and activewear',
    productCount: 5400,
    color: 'from-green-400 to-emerald-600',
    icon: '⚽',
  },
  {
    id: 5,
    name: 'Beauty',
    description: 'Skincare and cosmetics',
    productCount: 4200,
    color: 'from-rose-400 to-rose-600',
    icon: '💄',
  },
  {
    id: 6,
    name: 'Automotive',
    description: 'Parts and accessories',
    productCount: 3100,
    color: 'from-orange-400 to-orange-600',
    icon: '🚗',
  },
];

function CategoryCard({ category, index }: { category: Category; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, delay: index * 0.1 }}
    >
      <Link href={`/category/${category.name.toLowerCase().replace(/\s+/g, '-')}`}>
        <motion.div
          whileHover={{ scale: 1.02, y: -5 }}
          whileTap={{ scale: 0.98 }}
          className="relative group h-full"
        >
          <div className="relative h-full p-6 rounded-2xl glass overflow-hidden transition-all duration-500 group-hover:shadow-neon">
            {/* Background Gradient */}
            <div className={`absolute inset-0 bg-gradient-to-br ${category.color} opacity-0 group-hover:opacity-10 transition-opacity duration-500`} />

            {/* Content */}
            <div className="relative z-10">
              {/* Icon */}
              <div className="text-5xl mb-4">{category.icon}</div>

              {/* Name */}
              <h3 className="text-xl font-display font-semibold text-white mb-2 group-hover:text-neon-blue transition-colors">
                {category.name}
              </h3>

              {/* Description */}
              <p className="text-sm text-white/50 mb-4">
                {category.description}
              </p>

              {/* Product Count & Arrow */}
              <div className="flex items-center justify-between">
                <span className="text-sm text-white/40">
                  {category.productCount.toLocaleString()} products
                </span>
                <motion.div
                  initial={{ x: 0, opacity: 0.5 }}
                  whileHover={{ x: 5, opacity: 1 }}
                  className="p-2 rounded-full bg-white/5 group-hover:bg-neon-blue/20 transition-colors"
                >
                  <ArrowUpRight className="w-4 h-4 text-white/70 group-hover:text-neon-blue transition-colors" />
                </motion.div>
              </div>
            </div>

            {/* Corner Decoration */}
            <div className={`absolute -bottom-10 -right-10 w-32 h-32 bg-gradient-to-br ${category.color} opacity-20 blur-3xl group-hover:opacity-40 transition-opacity`} />
          </div>
        </motion.div>
      </Link>
    </motion.div>
  );
}

export default function Categories() {
  return (
    <section className="py-24 relative overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-midnight-900 via-midnight-800 to-midnight-900" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <span className="inline-block px-4 py-2 rounded-full glass text-sm text-neon-purple mb-4">
            Browse by Category
          </span>
          <h2 className="text-4xl md:text-5xl font-display font-bold text-white mb-4">
            Explore <span className="gradient-text">Categories</span>
          </h2>
          <p className="text-white/60 max-w-2xl mx-auto">
            Find exactly what you are looking for across our diverse range of categories
          </p>
        </motion.div>

        {/* Categories Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {categories.map((category, index) => (
            <CategoryCard key={category.id} category={category} index={index} />
          ))}
        </div>
      </div>
    </section>
  );
}
