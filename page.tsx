'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import dynamic from 'next/dynamic';
import Navbar from '@/components/Navbar';
import Hero from '@/components/Hero';
import FeaturedProducts from '@/components/FeaturedProducts';
import Categories from '@/components/Categories';
import VendorShowcase from '@/components/VendorShowcase';
import Footer from '@/components/Footer';

// Dynamic import for the 3D intro animation
const AuraIntro = dynamic(() => import('@/components/AuraIntro'), {
  ssr: false,
  loading: () => <IntroFallback />
});

function IntroFallback() {
  return (
    <div className="fixed inset-0 bg-midnight-900 flex items-center justify-center z-50">
      <motion.div
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-center"
      >
        <h1 className="text-6xl md:text-8xl font-display font-bold gradient-text">
          AURA
        </h1>
        <motion.div
          className="mt-4 w-48 h-1 bg-gradient-to-r from-neon-blue via-neon-purple to-neon-pink mx-auto rounded-full"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 1.5, ease: "easeInOut" }}
        />
      </motion.div>
    </div>
  );
}

export default function Home() {
  const [showIntro, setShowIntro] = useState(true);
  const [introComplete, setIntroComplete] = useState(false);

  useEffect(() => {
    // Check if user has seen intro before
    const hasSeenIntro = sessionStorage.getItem('aura-intro-seen');
    if (hasSeenIntro) {
      setShowIntro(false);
      setIntroComplete(true);
    }
  }, []);

  const handleIntroComplete = () => {
    setIntroComplete(true);
    sessionStorage.setItem('aura-intro-seen', 'true');
    setTimeout(() => setShowIntro(false), 500);
  };

  return (
    <main className="min-h-screen bg-midnight-900">
      <AnimatePresence mode="wait">
        {showIntro && (
          <motion.div
            key="intro"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: "easeInOut" }}
            className="fixed inset-0 z-50"
          >
            <AuraIntro onComplete={handleIntroComplete} />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: introComplete ? 1 : 0 }}
        transition={{ duration: 0.8, delay: 0.2 }}
      >
        <Navbar />
        <Hero />
        <Categories />
        <FeaturedProducts />
        <VendorShowcase />
        <Footer />
      </motion.div>
    </main>
  );
}
