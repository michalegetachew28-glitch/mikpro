import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import './LandingPage.css';
import { Shield, Map, Box, CheckCircle, Fingerprint, Wrench, ArrowRight, Activity, Droplet, Disc, Wind, Settings, Globe, Download, Phone, Mail } from 'lucide-react';
import { translations } from '../data/translations';
import {
  HeroAutomotiveStage,
  AboutGarageBayGraphic,
  ServiceCardMotionAccent,
} from './LandingMotionGraphics';

const LandingPage = () => {
  const { currentUser } = useAuth();
  const { language, setLanguage, deferredPrompt, setDeferredPrompt } = useAppContext();
  const [isScrolled, setIsScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [isAppInstalled, setIsAppInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator?.standalone === true;
    let markedInstalled = false;
    try {
      markedInstalled = localStorage.getItem('mechpro_pwa_installed') === '1';
    } catch {}
    return isStandalone || markedInstalled;
  });
  const pendingInstallRef = useRef(false);
  const containerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    if (typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
      navigator.getInstalledRelatedApps()
        .then((apps) => {
          if (!cancelled && Array.isArray(apps) && apps.length > 0) {
            try { localStorage.setItem('mechpro_pwa_installed', '1'); } catch {}
            setIsAppInstalled(true);
            setDeferredPrompt(null);
            window.__deferredInstallPrompt = null;
          }
        })
        .catch(() => {});
    }
    const onBeforeInstall = () => {
      try { localStorage.removeItem('mechpro_pwa_installed'); } catch {}
      setIsAppInstalled(false);
    };
    const onInstalled = () => {
      try { localStorage.setItem('mechpro_pwa_installed', '1'); } catch {}
      setIsAppInstalled(true);
      setDeferredPrompt(null);
      window.__deferredInstallPrompt = null;
      pendingInstallRef.current = false;
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      cancelled = true;
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [setDeferredPrompt]);

  useEffect(() => {
    const promptEvent = deferredPrompt || window.__deferredInstallPrompt;
    if (pendingInstallRef.current && promptEvent && !isAppInstalled) {
      pendingInstallRef.current = false;
      promptEvent.prompt();
      promptEvent.userChoice.then(({ outcome }) => {
        if (outcome === 'accepted') {
          try { localStorage.setItem('mechpro_pwa_installed', '1'); } catch {}
          setDeferredPrompt(null);
          window.__deferredInstallPrompt = null;
          setIsAppInstalled(true);
        }
      }).catch(() => {});
    }
  }, [deferredPrompt, isAppInstalled, setDeferredPrompt]);

  const handleInstallClick = async () => {
    if (isAppInstalled) return;
    const promptEvent = deferredPrompt || window.__deferredInstallPrompt;
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          try { localStorage.setItem('mechpro_pwa_installed', '1'); } catch {}
          setDeferredPrompt(null);
          window.__deferredInstallPrompt = null;
          setIsAppInstalled(true);
        }
      } catch {
        // Ignore cancelled prompt errors
      }
      return;
    }
    pendingInstallRef.current = true;
  };

  // If already logged in, we stay on the page but allow navigation to dashboard
  const isLogged = !!currentUser;

  const t = translations[language] || translations.en;

  // Scroll to hash target when navigating from /about to /#services or /#features
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash) return;
    const target = document.querySelector(hash);
    if (target) {
      setTimeout(() => target.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, []);

  // Scroll-driven header state, progress bar, and subtle CSS parallax variable
  useEffect(() => {
    let rafId = null;
    const updateScroll = () => {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? Math.min(100, Math.max(0, (scrollY / docHeight) * 100)) : 0;

      setIsScrolled(scrollY > 24);
      setScrollProgress(progress);

      if (containerRef.current) {
        containerRef.current.style.setProperty('--scroll-y', `${scrollY}px`);
      }
      rafId = null;
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(updateScroll);
      }
    };

    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Scroll-triggered reveal animations via IntersectionObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const targets = container.querySelectorAll('.reveal-on-scroll');
    if (!('IntersectionObserver' in window)) {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="landing-container dark-theme">
      {/* Top Scroll Progress Indicator */}
      <div className="scroll-progress-track" aria-hidden="true">
        <div className="scroll-progress-bar" style={{ width: `${scrollProgress}%` }} />
      </div>

      {/* Header */}
      <header className={`landing-header glass-panel ${isScrolled ? 'is-scrolled' : ''}`}>
        <div className="logo-container">
          <div className="logo-icon">
            <Wrench size={20} />
          </div>
          <span className="brand-wordmark">MechPro</span>
        </div>

        <nav className="header-nav" aria-label="Primary navigation">
          <a href="#home" className="nav-link">{t.landingHome}</a>
          <Link to="/about" className="nav-link">{t.landingAbout}</Link>
          <a href="#services" className="nav-link">{t.landingServices}</a>
          <a href="#features" className="nav-link">{t.landingFeatures}</a>
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className="language-select"
            aria-label={language === 'am' ? 'Switch language to English' : 'Switch language to Amharic'}
            onClick={() => setLanguage(language === 'am' ? 'en' : 'am')}
          >
            <Globe size={18} />
            <span>{language === 'am' ? 'English' : 'አማርኛ'}</span>
          </button>
          {!isAppInstalled && Boolean(deferredPrompt || (typeof window !== 'undefined' && window.__deferredInstallPrompt)) && (
            <button
              type="button"
              className="btn-install-pwa"
              onClick={handleInstallClick}
              title="Install MechPro App"
            >
              <Download size={16} />
              <span>{t['Install App'] || 'Install App'}</span>
            </button>
          )}
          {isLogged ? (
            <Link to="/dashboard" className="btn-get-started">{t.goToDashboard}</Link>
          ) : (
            <>
              <Link to="/login" className="btn-login">{t.landingLogin}</Link>
              <Link to="/login" className="btn-get-started">{t.landingGetStarted}</Link>
            </>
          )}
        </div>
      </header>

      <main>
      {/* Hero Section */}
      <section id="home" className="hero-section">
        <div className="hero-grid-backdrop" aria-hidden="true" />

        <div className="hero-content">
          <h1 className="hero-title">
            {t.heroTitle1} <br />
            <span className="text-gradient">{t.heroTitle2}</span>
          </h1>
          <p className="hero-subtitle">
            {t.heroSubtitle}
          </p>
          <div className="hero-cta">
            <Link to={isLogged ? '/dashboard' : '/login'} className="btn-primary-large">
              {isLogged ? t.goToDashboard : t.landingCta} <ArrowRight size={20} />
            </Link>
            <a href="#services" className="btn-secondary-large">
              {t.landingExplore}
            </a>
          </div>
        </div>

        <div className="hero-image-container">
          <HeroAutomotiveStage />
        </div>

        {/* Decorative parallax elements for the hero background */}
        <div className="blob blob-1" aria-hidden="true" />
        <div className="blob blob-2" aria-hidden="true" />
      </section>

      {/* About Section */}
      <section id="about" className="about-section">
        <div className="section-header reveal-on-scroll">
          <h2>{t.aboutTitle}</h2>
          <p>{t.aboutSubtitle}</p>
        </div>
        <div className="about-content-wrapper">
          <div className="about-text glass-panel reveal-on-scroll reveal-delay-1">
            <p>
              <strong>{t.aboutP1}</strong>
            </p>
            <p>
              {t.aboutP2}
            </p>
            <Link to="/about" className="about-learn-more-link">
              {t.aboutLearnMore} <ArrowRight size={16} />
            </Link>
          </div>
          <div className="about-image-container reveal-on-scroll reveal-delay-2">
            <AboutGarageBayGraphic />
          </div>
        </div>
      </section>

      {/* Services Section */}
      <section id="services" className="services-section">
        <div className="section-header reveal-on-scroll">
          <h2>{t.servicesTitle}</h2>
          <p>{t.servicesSubtitle}</p>
        </div>
        <div className="services-grid">
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-1">
            <ServiceCardMotionAccent type="diagnostics" />
            <h3><span className="srv-icon-badge"><Activity size={22} color="var(--primary)" /></span> {t.srv1Title}</h3>
            <p>{t.srv1Desc}</p>
          </div>
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-2">
            <ServiceCardMotionAccent type="fluids" />
            <h3><span className="srv-icon-badge"><Droplet size={22} color="var(--success)" /></span> {t.srv2Title}</h3>
            <p>{t.srv2Desc}</p>
          </div>
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-3">
            <ServiceCardMotionAccent type="safety" />
            <h3><span className="srv-icon-badge"><Shield size={22} color="var(--danger)" /></span> {t.srv3Title}</h3>
            <p>{t.srv3Desc}</p>
          </div>
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-1">
            <ServiceCardMotionAccent type="wheels" />
            <h3><span className="srv-icon-badge"><Disc size={22} color="var(--warning)" /></span> {t.srv4Title}</h3>
            <p>{t.srv4Desc}</p>
          </div>
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-2">
            <ServiceCardMotionAccent type="airflow" />
            <h3><span className="srv-icon-badge"><Wind size={22} color="var(--accent)" /></span> {t.srv5Title}</h3>
            <p>{t.srv5Desc}</p>
          </div>
          <div className="service-card glass-panel reveal-on-scroll reveal-delay-3">
            <ServiceCardMotionAccent type="maintenance" />
            <h3><span className="srv-icon-badge"><Settings size={22} color="var(--primary-hover)" /></span> {t.srv6Title}</h3>
            <p>{t.srv6Desc}</p>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="features-section">
        <div className="section-header reveal-on-scroll">
          <h2>{t.featuresTitle}</h2>
          <p>{t.featuresSubtitle}</p>
        </div>

        <div className="features-grid">
          <div className="feature-card glass-panel reveal-on-scroll reveal-delay-1">
            <div className="feature-icon icon-blue">
              <Map size={28} />
            </div>
            <h3>{t.feat1Title}</h3>
            <p>{t.feat1Desc}</p>
          </div>

          <div className="feature-card glass-panel reveal-on-scroll reveal-delay-2">
            <div className="feature-icon icon-pink">
              <Box size={28} />
            </div>
            <h3>{t.feat2Title}</h3>
            <p>{t.feat2Desc}</p>
          </div>

          <div className="feature-card glass-panel reveal-on-scroll reveal-delay-3">
            <div className="feature-icon icon-orange">
              <Shield size={28} />
            </div>
            <h3>{t.feat3Title}</h3>
            <p>{t.feat3Desc}</p>
          </div>

          <div className="feature-card glass-panel reveal-on-scroll reveal-delay-4">
            <div className="feature-icon icon-success">
              <CheckCircle size={28} />
            </div>
            <h3>{t.feat4Title}</h3>
            <p>{t.feat4Desc}</p>
          </div>

          <div className="feature-card glass-panel reveal-on-scroll reveal-delay-5">
            <div className="feature-icon icon-purple">
              <Fingerprint size={28} />
            </div>
            <h3>{t.feat5Title}</h3>
            <p>{t.feat5Desc}</p>
          </div>
        </div>
      </section>

      {/* Contact Section */}
      <section id="contact" className="contact-section">
        <div className="section-header reveal-on-scroll">
          <h2>{t.contactTitle}</h2>
          <p>{t.contactSubtitle}</p>
        </div>

        <div className="contact-info-grid">
          <a
            href="tel:0906875688"
            className="contact-card glass-panel reveal-on-scroll reveal-delay-1"
          >
            <div className="contact-icon icon-blue">
              <Phone size={26} />
            </div>
            <div className="contact-card-body">
              <span className="contact-label">{t.phone || 'Phone'}</span>
              <span className="contact-value">0906875688</span>
            </div>
          </a>

          <a
            href="mailto:mechproet@gmail.com"
            className="contact-card glass-panel reveal-on-scroll reveal-delay-2"
          >
            <div className="contact-icon icon-success">
              <Mail size={26} />
            </div>
            <div className="contact-card-body">
              <span className="contact-label">{t.email || 'Email'}</span>
              <span className="contact-value">mechproet@gmail.com</span>
            </div>
          </a>
        </div>
      </section>

      {/* Footer */}
      </main>
      <footer className="landing-footer">
        <div className="footer-content">
          <div className="footer-brand-block">
            <div className="footer-logo">
              <div className="logo-icon">
                <Wrench size={16} />
              </div>
              <span className="footer-brand-name">MechPro</span>
            </div>
            <p className="footer-brand-meta">
              MechPro Ethiopia • <a href="https://mech.pro.et/">mech.pro.et</a> • <a href="tel:+251906875688">+251 906 875 688</a> • <a href="mailto:mechproet@gmail.com">mechproet@gmail.com</a>
            </p>
          </div>
          <nav className="footer-nav" aria-label="Footer navigation">
            <a href="#home">{t.landingHome}</a>
            <Link to="/about">{t.landingAbout}</Link>
            <a href="#services">{t.landingServices}</a>
            <a href="#features">{t.landingFeatures}</a>
            <Link to="/login">{t.landingLogin}</Link>
          </nav>
          <p className="footer-copyright">&copy; {new Date().getFullYear()} {t.landingFooterText}</p>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
