'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { Star, TrendingUp, Package, CheckCircle } from 'lucide-react';

interface Vendor {
  id: number;
  name: string;
  logo: string;
  rating: number;
  sales: number;
  products: number;
  verified: boolean;
  specialty: string;
}

const vendors: Vendor[] = [
  {
    id: 1,
    name: 'TechNova',
    logo: 'TN',
    rating: 4.9,
    sales: 15000,
    products: 450,
    verified: true,
    specialty: 'Electronics',
  },
  {
    id: 2,
    name: 'StyleHub',
    logo: 'SH',
    rating: 4.8,
    sales: 12000,
    products: 890,
    verified: true,
    specialty: 'Fashion',
  },
  {
    id: 3,
    name: 'HomeComfort',
    logo: 'HC',
    rating: 4.7,
    sales: 8900,
    products: 320,
    verified: true,
    specialty: 'Home & Living',
  },
  {
    id: 4,
    name: 'FitPro',
    logo: 'FP',
    rating: 4.9,
    sales: 7600,
    products: 210,
    verified: true,
    specialty: 'Sports',
  },
];

function VendorCard({ vendor, index }: { vendor: Vendor; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, delay: index * 0.1 }}
      className="group"
    >
      <Link href={`/vendor/${vendor.name.toLowerCase()}`}>
        <motion.div
          whileHover={{ y: -5 }}
          className="relative p-6 rounded-2xl glass overflow-hidden transition-all duration-500 group-hover:shadow-neon"
        >
          {/* Header */}
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-4">
              {/* Logo */}
              <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-neon-blue to-neon-purple flex items-center justify-center text-white font-bold text-lg">
                {vendor.logo}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold text-white group-hover:text-neon-blue transition-colors">
                    {vendor.name}
                  </h3>
                  {vendor.verified && (
                    <CheckCircle className="w-4 h-4 text-green-400" />
                  )}
                </div>
                <span className="text-sm text-white/50">{vendor.specialty}</span>
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="text-center p-3 rounded-lg bg-white/5">
              <div className="flex items-center justify-center gap-1 mb-1">
                <Star className="w-4 h-4 text-yellow-500 fill-yellow-500" />
                <span className="text-white font-medium">{vendor.rating}</span>
              </div>
              <span className="text-xs text-white/40">Rating</span>
            </div>
            <div className="text-center p-3 rounded-lg bg-white/5">
              <div className="flex items-center justify-center gap-1 mb-1">
                <TrendingUp className="w-4 h-4 text-neon-blue" />
                <span className="text-white font-medium">
                  {(vendor.sales / 1000).toFixed(1)}K
                </span>
              </div>
              <span className="text-xs text-white/40">Sales</span>
            </div>
            <div className="text-center p-3 rounded-lg bg-white/5">
              <div className="flex items-center justify-center gap-1 mb-1">
                <Package className="w-4 h-4 text-neon-purple" />
                <span className="text-white font-medium">{vendor.products}</span>
              </div>
              <span className="text-xs text-white/40">Products</span>
            </div>
          </div>

          {/* CTA */}
          <div className="text-center">
            <span className="text-sm text-neon-blue group-hover:underline">
              View Store →
            </span>
          </div>
        </motion.div>
      </Link>
    </motion.div>
  );
}

export default function VendorShowcase() {
  return (
    <section className="py-24 relative overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 cyber-grid opacity-20" />

      {/* Gradient Orbs */}
      <motion.div
        className="absolute top-1/2 left-0 w-96 h-96 bg-neon-purple/10 rounded-full blur-[120px]"
        animate={{
          x: [0, 50, 0],
          opacity: [0.3, 0.5, 0.3],
        }}
        transition={{
          duration: 8,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <span className="inline-block px-4 py-2 rounded-full glass text-sm text-neon-pink mb-4">
            Trusted Partners
          </span>
          <h2 className="text-4xl md:text-5xl font-display font-bold text-white mb-4">
            Featured <span className="gradient-text">Vendors</span>
          </h2>
          <p className="text-white/60 max-w-2xl mx-auto">
            Shop with confidence from our curated selection of verified vendors
          </p>
        </motion.div>

        {/* Vendors Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
          {vendors.map((vendor, index) => (
            <VendorCard key={vendor.id} vendor={vendor} index={index} />
          ))}
        </div>

        {/* Become a Vendor CTA */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center"
        >
          <div className="inline-block p-8 rounded-3xl glass">
            <h3 className="text-2xl font-display font-semibold text-white mb-3">
              Want to sell on AURA?
            </h3>
            <p className="text-white/60 mb-6 max-w-md">
              Join thousands of successful vendors and reach millions of customers worldwide
            </p>
            <Link href="/vendor/apply">
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="px-8 py-4 bg-gradient-to-r from-neon-blue to-neon-purple rounded-full text-white font-medium shadow-neon hover:shadow-neon-lg transition-shadow"
              >
                Become a Vendor
              </motion.button>
            </Link>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
