'use client';

import { useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import Link from 'next/link';
import { ShoppingCart, Heart, Star, Eye } from 'lucide-react';

interface Product {
  id: number;
  name: string;
  price: number;
  originalPrice?: number;
  rating: number;
  reviews: number;
  image: string;
  vendor: string;
  badge?: string;
}

const products: Product[] = [
  {
    id: 1,
    name: 'Neon Cyber Headset',
    price: 299.99,
    originalPrice: 399.99,
    rating: 4.8,
    reviews: 128,
    image: '/products/headset.jpg',
    vendor: 'TechNova',
    badge: 'Best Seller',
  },
  {
    id: 2,
    name: 'Quantum Smartwatch',
    price: 449.99,
    rating: 4.9,
    reviews: 256,
    image: '/products/watch.jpg',
    vendor: 'FutureGear',
    badge: 'New',
  },
  {
    id: 3,
    name: 'Holographic Display',
    price: 1299.99,
    originalPrice: 1599.99,
    rating: 4.7,
    reviews: 89,
    image: '/products/display.jpg',
    vendor: 'Visionary Tech',
    badge: 'Limited',
  },
  {
    id: 4,
    name: 'Neon Gaming Keyboard',
    price: 179.99,
    rating: 4.6,
    reviews: 342,
    image: '/products/keyboard.jpg',
    vendor: 'GameChanger',
  },
];

function ProductCard({ product, index }: { product: Product; index: number }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isHovered, setIsHovered] = useState(false);

  // Mouse position for 3D effect
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  // Smooth spring animation
  const springConfig = { damping: 25, stiffness: 300 };
  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [15, -15]), springConfig);
  const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-15, 15]), springConfig);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    mouseX.set(x);
    mouseY.set(y);
  };

  const handleMouseLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
    setIsHovered(false);
  };

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 50 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6, delay: index * 0.1 }}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={handleMouseLeave}
      style={{
        rotateX,
        rotateY,
        transformStyle: 'preserve-3d',
      }}
      className="relative group perspective-1000"
    >
      <div className="relative glass rounded-2xl overflow-hidden transition-all duration-500 group-hover:shadow-neon">
        {/* Badge */}
        {product.badge && (
          <div className="absolute top-4 left-4 z-10">
            <span className={`px-3 py-1 rounded-full text-xs font-medium ${
              product.badge === 'Best Seller'
                ? 'bg-gradient-to-r from-yellow-500 to-orange-500'
                : product.badge === 'New'
                ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                : 'bg-gradient-to-r from-neon-pink to-neon-purple'
            } text-white`}>
              {product.badge}
            </span>
          </div>
        )}

        {/* Wishlist Button */}
        <motion.button
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/30 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <Heart className="w-5 h-5 text-white/70 hover:text-neon-pink transition-colors" />
        </motion.button>

        {/* Product Image */}
        <div className="relative aspect-square overflow-hidden bg-gradient-to-br from-midnight-800 to-midnight-700">
          <motion.div
            style={{
              transform: 'translateZ(50px)',
            }}
            className="w-full h-full flex items-center justify-center"
          >
            {/* Placeholder for product image */}
            <div className="w-3/4 h-3/4 bg-gradient-to-br from-neon-blue/20 to-neon-purple/20 rounded-2xl flex items-center justify-center">
              <span className="text-6xl">📦</span>
            </div>
          </motion.div>

          {/* Quick Actions Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: isHovered ? 1 : 0 }}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center gap-4"
          >
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              className="p-3 rounded-full bg-white/20 backdrop-blur-sm text-white hover:bg-white/30 transition-colors"
            >
              <Eye className="w-6 h-6" />
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              className="p-3 rounded-full bg-neon-blue text-white hover:bg-neon-blue/80 transition-colors"
            >
              <ShoppingCart className="w-6 h-6" />
            </motion.button>
          </motion.div>
        </div>

        {/* Product Info */}
        <div className="p-5" style={{ transform: 'translateZ(30px)' }}>
          <div className="text-xs text-white/50 mb-2">{product.vendor}</div>
          <h3 className="text-lg font-medium text-white mb-2 group-hover:text-neon-blue transition-colors line-clamp-1">
            {product.name}
          </h3>

          {/* Rating */}
          <div className="flex items-center gap-2 mb-3">
            <div className="flex items-center gap-1">
              <Star className="w-4 h-4 fill-yellow-500 text-yellow-500" />
              <span className="text-sm text-white/80">{product.rating}</span>
            </div>
            <span className="text-sm text-white/40">({product.reviews})</span>
          </div>

          {/* Price */}
          <div className="flex items-center gap-3">
            <span className="text-xl font-bold gradient-text">
              ${product.price.toFixed(2)}
            </span>
            {product.originalPrice && (
              <span className="text-sm text-white/40 line-through">
                ${product.originalPrice.toFixed(2)}
              </span>
            )}
          </div>
        </div>

        {/* Glow Effect on Hover */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: isHovered ? 1 : 0 }}
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(circle at 50% 50%, rgba(0, 243, 255, 0.1) 0%, transparent 70%)',
          }}
        />
      </div>
    </motion.div>
  );
}

export default function FeaturedProducts() {
  return (
    <section className="py-24 relative overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 cyber-grid opacity-30" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <span className="inline-block px-4 py-2 rounded-full glass text-sm text-neon-blue mb-4">
            Curated Selection
          </span>
          <h2 className="text-4xl md:text-5xl font-display font-bold text-white mb-4">
            Featured <span className="gradient-text">Products</span>
          </h2>
          <p className="text-white/60 max-w-2xl mx-auto">
            Discover our handpicked selection of premium products from top-rated vendors
          </p>
        </motion.div>

        {/* Products Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {products.map((product, index) => (
            <ProductCard key={product.id} product={product} index={index} />
          ))}
        </div>

        {/* View All Button */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mt-12"
        >
          <Link href="/products">
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="px-8 py-4 glass rounded-full text-white font-medium hover:bg-white/10 transition-colors"
            >
              View All Products
            </motion.button>
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
