import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';

const inter = Inter({ 
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'AURA | Next-Gen Multi-Vendor Marketplace',
  description: 'Discover premium products from verified vendors. Secure payments, real-time delivery tracking, and unparalleled shopping experience.',
  keywords: ['ecommerce', 'marketplace', 'multi-vendor', 'shopping', 'online store'],
  authors: [{ name: 'AURA Platform' }],
  openGraph: {
    title: 'AURA | Next-Gen Multi-Vendor Marketplace',
    description: 'Discover premium products from verified vendors.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
