'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useAnimation, useMotionValue, useTransform } from 'framer-motion';

interface Particle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  opacity: number;
  color: string;
}

interface AuraIntroProps {
  onComplete: () => void;
}

export default function AuraIntro({ onComplete }: AuraIntroProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animationRef = useRef<number>();
  const [phase, setPhase] = useState<'particles' | 'forming' | 'glow' | 'complete'>('particles');
  const controls = useAnimation();
  
  const glowIntensity = useMotionValue(0);
  const glowRadius = useTransform(glowIntensity, [0, 1], [0, 200]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Initialize particles
    const particleCount = 150;
    const colors = ['#00f3ff', '#b026ff', '#ff006e', '#00ffff', '#ffffff'];
    
    particlesRef.current = Array.from({ length: particleCount }, (_, i) => ({
      id: i,
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 2,
      vy: (Math.random() - 0.5) * 2,
      size: Math.random() * 3 + 1,
      opacity: Math.random() * 0.5 + 0.3,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let frameCount = 0;
    const animate = () => {
      ctx.fillStyle = 'rgba(10, 10, 15, 0.1)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;

      particlesRef.current.forEach((particle, index) => {
        // Update position
        if (phase === 'particles') {
          particle.x += particle.vx;
          particle.y += particle.vy;

          // Bounce off edges
          if (particle.x < 0 || particle.x > canvas.width) particle.vx *= -1;
          if (particle.y < 0 || particle.y > canvas.height) particle.vy *= -1;
        } else if (phase === 'forming') {
          // Move towards center to form letters
          const targetX = centerX + (index % 2 === 0 ? -50 : 50);
          const targetY = centerY;
          particle.x += (targetX - particle.x) * 0.05;
          particle.y += (targetY - particle.y) * 0.05;
        }

        // Draw particle
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        ctx.fillStyle = particle.color;
        ctx.globalAlpha = particle.opacity;
        ctx.fill();

        // Draw connections
        if (phase === 'forming' || phase === 'glow') {
          particlesRef.current.slice(index + 1).forEach((other) => {
            const dx = particle.x - other.x;
            const dy = particle.y - other.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < 100) {
              ctx.beginPath();
              ctx.moveTo(particle.x, particle.y);
              ctx.lineTo(other.x, other.y);
              ctx.strokeStyle = `rgba(0, 243, 255, ${0.2 * (1 - distance / 100)})`;
              ctx.lineWidth = 0.5;
              ctx.stroke();
            }
          });
        }
      });

      ctx.globalAlpha = 1;
      frameCount++;
      animationRef.current = requestAnimationFrame(animate);
    };

    animate();

    // Phase transitions
    const phaseTimer = setTimeout(() => setPhase('forming'), 2000);
    const glowTimer = setTimeout(() => {
      setPhase('glow');
      glowIntensity.set(1);
    }, 4000);
    const completeTimer = setTimeout(() => {
      setPhase('complete');
      onComplete();
    }, 5500);

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
      clearTimeout(phaseTimer);
      clearTimeout(glowTimer);
      clearTimeout(completeTimer);
    };
  }, [onComplete, glowIntensity]);

  return (
    <div className="relative w-full h-full bg-midnight-900 overflow-hidden">
      {/* Particle Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0"
        style={{ filter: phase === 'glow' ? 'blur(0.5px)' : 'none' }}
      />

      {/* AURA Text */}
      <motion.div
        className="absolute inset-0 flex items-center justify-center"
        initial={{ opacity: 0 }}
        animate={{ 
          opacity: phase === 'forming' ? 0.3 : phase === 'glow' ? 1 : 1,
          scale: phase === 'glow' ? 1.1 : 1
        }}
        transition={{ duration: 1, ease: "easeOut" }}
      >
        <h1 
          className="text-[12rem] md:text-[20rem] font-display font-bold tracking-tighter select-none"
          style={{
            background: 'linear-gradient(135deg, #00f3ff 0%, #b026ff 50%, #ff006e 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
            filter: phase === 'glow' ? 'drop-shadow(0 0 30px rgba(0, 243, 255, 0.8))' : 'none',
            textShadow: phase === 'glow' ? '0 0 60px rgba(176, 38, 255, 0.5)' : 'none',
          }}
        >
          AURA
        </h1>
      </motion.div>

      {/* Glow Effect */}
      <motion.div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(0, 243, 255, 0.3) 0%, transparent 70%)`,
          opacity: glowIntensity,
        }}
      />

      {/* Tagline */}
      <motion.div
        className="absolute bottom-32 left-0 right-0 text-center"
        initial={{ opacity: 0, y: 20 }}
        animate={{ 
          opacity: phase === 'glow' ? 1 : 0,
          y: phase === 'glow' ? 0 : 20
        }}
        transition={{ duration: 0.8, delay: 0.3 }}
      >
        <p className="text-xl md:text-2xl text-white/80 font-light tracking-widest uppercase">
          The Future of Commerce
        </p>
      </motion.div>

      {/* Loading Bar */}
      <motion.div
        className="absolute bottom-20 left-1/2 -translate-x-1/2 w-64 h-1 bg-white/10 rounded-full overflow-hidden"
        initial={{ opacity: 0 }}
        animate={{ opacity: phase === 'particles' ? 1 : 0 }}
      >
        <motion.div
          className="h-full bg-gradient-to-r from-neon-blue via-neon-purple to-neon-pink"
          initial={{ width: '0%' }}
          animate={{ width: '100%' }}
          transition={{ duration: 5, ease: "easeInOut" }}
        />
      </motion.div>

      {/* Particle Count Indicator */}
      <motion.div
        className="absolute top-8 right-8 text-right"
        initial={{ opacity: 0 }}
        animate={{ opacity: phase === 'particles' ? 0.5 : 0 }}
      >
        <p className="text-xs text-white/40 font-mono">
          INITIALIZING PARTICLE SYSTEM
        </p>
        <p className="text-lg text-neon-blue font-mono">
          {particlesRef.current.length.toString().padStart(3, '0')} PARTICLES
        </p>
      </motion.div>
    </div>
  );
}
