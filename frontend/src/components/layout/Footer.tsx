import { Link } from "react-router-dom";
import { ShieldCheck, Lock, Globe } from "lucide-react";

export function Footer() {
  return (
    <footer className="border-t border-[var(--border-subtle)] mt-20">
      <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-14 grid grid-cols-1 md:grid-cols-4 gap-10">
        <div className="md:col-span-2 space-y-3">
          <div className="font-serif text-2xl tracking-[0.12em] uppercase text-[var(--text-primary)]">
            LuxeAuctions
          </div>
          <p className="text-sm text-[var(--text-muted)] max-w-md leading-relaxed">
            An editorial digital saleroom dedicated to exceptional horology, collector motorcars,
            museum-grade fine art, and heritage high jewelry. Every lot is inspected, documented,
            and settled through insured escrow.
          </p>
          <div className="flex flex-wrap gap-5 pt-2 text-[11px] uppercase tracking-[0.14em] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-champagne" /> Authenticated Provenance
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-champagne" /> Atomic Bid Engine
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-champagne" /> Global Insured Transit
            </span>
          </div>
        </div>
        <div>
          <div className="editorial-label text-champagne mb-3">Salerooms</div>
          <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
            <li><Link to="/catalog?category=watches" className="hover:text-champagne transition-colors">Fine Watches</Link></li>
            <li><Link to="/catalog?category=cars" className="hover:text-champagne transition-colors">Collector Cars</Link></li>
            <li><Link to="/catalog?category=art" className="hover:text-champagne transition-colors">Rare Art</Link></li>
            <li><Link to="/catalog?category=jewelry" className="hover:text-champagne transition-colors">Heritage Jewelry</Link></li>
          </ul>
        </div>
        <div>
          <div className="editorial-label text-champagne mb-3">Collector Services</div>
          <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
            <li><Link to="/dashboard" className="hover:text-champagne transition-colors">Bidder Dashboard</Link></li>
            <li><Link to="/consignor" className="hover:text-champagne transition-colors">Consignor Studio</Link></li>
            <li><Link to="/login" className="hover:text-champagne transition-colors">Register Paddle</Link></li>
            <li className="text-[var(--text-muted)]">Anti-Sniping Soft Close: +2m</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-[var(--border-subtle)] py-5 px-5 md:px-8">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <span>© 2026 LuxeAuctions Digital Saleroom. Demo portfolio application — mock escrow only.</span>
          <span className="font-mono tracking-wider">BUYER&apos;S PREMIUM 20%</span>
        </div>
      </div>
    </footer>
  );
}
