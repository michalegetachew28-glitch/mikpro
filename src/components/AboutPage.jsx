import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { translations } from '../data/translations';
import {
  Wrench,
  Globe,
  ArrowRight,
  CheckCircle,
  MapPin,
  Phone,
  Mail,
  Shield,
  Box,
  Map,
  Fingerprint,
  FileText,
} from 'lucide-react';
import './LandingPage.css';

const ABOUT_COPY = {
  en: {
    eyebrow: 'Official Brand Profile • MechPro Ethiopia',
    h1: 'About MechPro — Ethiopian Garage Management Software Platform',
    lead: 'MechPro (mech.pro.et) is an Ethiopian garage management software platform built to modernize auto repair shops, service centers, and roadside assistance teams across Ethiopia.',
    overviewTitle: 'What Is MechPro?',
    overviewP1:
      'MechPro is a cloud-enabled garage management system designed specifically for the operational realities of Ethiopian automotive workshops. It connects workshop administrators, mechanics, storekeepers, cashiers, receptionists, and vehicle owners inside one structured digital platform.',
    overviewP2:
      'Instead of relying on paper job cards, scattered spreadsheets, or manual stock logs, garages using MechPro manage vehicle intake, diagnostics, repair assignments, spare parts requests, customer approvals, invoicing, and staff attendance in real time.',
    ethiopiaTitle: 'Designed for Garages in Ethiopia',
    ethiopiaP1:
      'MechPro is tailored for Ethiopian businesses with bilingual English and Amharic (አማርኛ) interfaces, Ethiopian license plate and address support, Ethiopian calendar compatibility, and offline-resilient Progressive Web App (PWA) capabilities.',
    ethiopiaP2:
      'Whether operating an independent auto repair shop in Addis Ababa or managing multi-role workshop teams elsewhere in Ethiopia, MechPro helps garages deliver transparent service and accurate turnaround times.',
    capabilitiesTitle: 'Core Capabilities of the MechPro Platform',
    capabilities: [
      {
        title: 'Vehicle & Repair Workflow Management',
        desc: 'Track vehicles from check-in and digital diagnostics through mechanic assignment, repair progress updates, and final quality checks.',
        icon: 'repairs',
      },
      {
        title: 'Spare Parts Inventory & Material Requests',
        desc: 'Monitor spare parts stock levels, receive low-stock alerts, approve mechanic material requests, and maintain accurate usage records.',
        icon: 'inventory',
      },
      {
        title: 'Billing, Invoices & Revenue Tracking',
        desc: 'Generate clear service invoices, record customer payments, and review workshop revenue and operational reports.',
        icon: 'billing',
      },
      {
        title: 'Staff Biometric & GPS Attendance',
        desc: 'Verify staff check-ins and check-outs using facial recognition and GPS workshop location boundaries, linked with payroll workflows.',
        icon: 'attendance',
      },
      {
        title: 'Live Roadside Assistance Tracking',
        desc: 'Coordinate mobile mechanics on live maps and share accurate arrival updates with stranded drivers.',
        icon: 'map',
      },
      {
        title: 'Role-Based Security & Customer Portal',
        desc: 'Dedicated access for administrators, mechanics, storekeepers, cashiers, and customers to view vehicle and repair status.',
        icon: 'security',
      },
    ],
    brandTitle: 'Official MechPro Brand & Contact Information',
    brandItems: [
      { label: 'Official Brand Name', value: 'MechPro' },
      { label: 'Platform Category', value: 'Ethiopian Garage Management Software Platform' },
      { label: 'Official Website', value: 'https://mech.pro.et/', href: 'https://mech.pro.et/' },
      { label: 'Service Region', value: 'Ethiopia' },
      { label: 'Official Phone', value: '+251 906 875 688', href: 'tel:+251906875688' },
      { label: 'Official Email', value: 'mechproet@gmail.com', href: 'mailto:mechproet@gmail.com' },
    ],
    ctaPrimary: 'Get Started with MechPro',
    ctaSecondary: 'Back to MechPro Home',
  },
  am: {
    eyebrow: 'ይፋዊ የብራንድ መገለጫ • MechPro ኢትዮጵያ',
    h1: 'ስለ MechPro — የኢትዮጵያ የጋራዥ አስተዳደር ሶፍትዌር መድረክ',
    lead: 'MechPro (mech.pro.et) በመላው ኢትዮጵያ የሚገኙ የመኪና ጥገና ጋራዦችን፣ የአገልግሎት ማዕከላትን እና የጎዳና ላይ እርዳታ ቡድኖችን አሠራር ለማዘመን የተገነባ የኢትዮጵያ የጋራዥ አስተዳደር ሶፍትዌር መድረክ ነው።',
    overviewTitle: 'MechPro ምንድን ነው?',
    overviewP1:
      'MechPro ለኢትዮጵያ የመኪና ጥገና ድርጅቶች ነባራዊ ሁኔታ ተስማምቶ የተዘጋጀ ዲጂታል የጋራዥ አስተዳደር ሥርዓት ነው። አስተዳዳሪዎችን፣ ሜካኒኮችን፣ የዕቃ ግምጃ ቤት ኃላፊዎችን፣ ገንዘብ ተቀባዮችን እና የተሽከርካሪ ባለቤቶችን በአንድ የተደራጀ መድረክ ያገናኛል።',
    overviewP2:
      'ጋራዦች በወረቀት እና በተበታተኑ መዝገቦች ከመሥራት ይልቅ የተሽከርካሪ መቀበያ፣ ምርመራ፣ የጥገና ምደባ፣ የመለዋወጫ ዕቃ ጥያቄ፣ ደረሰኝ አዘገጃጀት እና የሰራተኞች አቴንዳንስን በቀጥታ መከታተል ይችላሉ።',
    ethiopiaTitle: 'በኢትዮጵያ ለሚገኙ ጋራዦች የተዘጋጀ',
    ethiopiaP1:
      'MechPro በእንግሊዝኛ እና በአማርኛ ቋንቋዎች፣ በኢትዮጵያ የሰሌዳ እና የአድራሻ አወቃቀር፣ በኢትዮጵያ የቀን መቁጠሪያ ድጋፍ እና ኢንተርኔት ሲቆራረጥም መሥራት በሚችል PWA ቴክኖሎጂ የተገነባ ነው።',
    ethiopiaP2:
      'በአዲስ አበባም ሆነ በሌሎች የኢትዮጵያ ከተሞች ለሚገኙ የመኪና ጥገና ማዕከላት ግልጽ አገልግሎት እና ፈጣን የጥገና ሂደትን ያረጋግጣል።',
    capabilitiesTitle: 'የMechPro መድረክ ዋና ዋና ችሎታዎች',
    capabilities: [
      {
        title: 'የተሽከርካሪ እና የጥገና ሂደት አስተዳደር',
        desc: 'ተሽከርካሪ ከገባበት ጊዜ ጀምሮ እስከ ምርመራ፣ የሜካኒክ ምደባ እና የመጨረሻ ማረጋገጫ ድረስ ያለውን ሂደት ይከታተሉ።',
        icon: 'repairs',
      },
      {
        title: 'የመለዋወጫ ዕቃ ቆጠራ እና ጥያቄ',
        desc: 'የመለዋወጫ ዕቃዎችን ክምችት ይቆጣጠሩ፣ ዝቅተኛ ክምችት ማንቂያ ይቀበሉ እና የሜካኒኮችን የዕቃ ጥያቄ ያጽድቁ።',
        icon: 'inventory',
      },
      {
        title: 'ክፍያ፣ ደረሰኝ እና የገቢ ክትትል',
        desc: 'ግልጽ የአገልግሎት ደረሰኞችን ያዘጋጁ፣ ክፍያዎችን ይመዝግቡ እና የጋራዥ ገቢ ሪፖርቶችን ይመልከቱ።',
        icon: 'billing',
      },
      {
        title: 'የሰራተኞች ባዮሜትሪክ እና GPS አቴንዳንስ',
        desc: 'የሰራተኞችን መግቢያ እና መውጫ በፊት መለያ እና በGPS የጋራዥ አካባቢ ማረጋገጫ ይቆጣጠሩ።',
        icon: 'attendance',
      },
      {
        title: 'በቀጥታ ካርታ የጎዳና ላይ እርዳታ',
        desc: 'የጎዳና ላይ ጥገና ቡድኖችን በቀጥታ ካርታ ላይ በመከታተል ለደንበኞች ትክክለኛ የመድረሻ ሰዓት ያሳውቁ።',
        icon: 'map',
      },
      {
        title: 'ሚና-ተኮር ደህንነት እና የደንበኛ መግቢያ',
        desc: 'ለአስተዳዳሪዎች፣ ሜካኒኮች፣ ግምጃ ቤት ኃላፊዎች እና ደንበኞች የተለየ እና ደህንነቱ የተጠበቀ መዳረሻ።',
        icon: 'security',
      },
    ],
    brandTitle: 'ይፋዊ የMechPro ብራንድ እና የመገኛ መረጃ',
    brandItems: [
      { label: 'ይፋዊ የብራንድ ስም', value: 'MechPro' },
      { label: 'የመድረክ ዓይነት', value: 'የኢትዮጵያ የጋራዥ አስተዳደር ሶፍትዌር መድረክ' },
      { label: 'ይፋዊ ድረ-ገጽ', value: 'https://mech.pro.et/', href: 'https://mech.pro.et/' },
      { label: 'የአገልግሎት ክልል', value: 'ኢትዮጵያ' },
      { label: 'ይፋዊ ስልክ', value: '+251 906 875 688', href: 'tel:+251906875688' },
      { label: 'ይፋዊ ኢሜይል', value: 'mechproet@gmail.com', href: 'mailto:mechproet@gmail.com' },
    ],
    ctaPrimary: 'በMechPro ይጀምሩ',
    ctaSecondary: 'ወደ መነሻ ገጽ ይመለሱ',
  },
};

const CapabilityIcon = ({ type }) => {
  switch (type) {
    case 'inventory':
      return <Box size={22} color="var(--primary)" />;
    case 'billing':
      return <FileText size={22} color="var(--success)" />;
    case 'attendance':
      return <Fingerprint size={22} color="var(--accent)" />;
    case 'map':
      return <Map size={22} color="var(--warning)" />;
    case 'security':
      return <Shield size={22} color="var(--danger)" />;
    default:
      return <CheckCircle size={22} color="var(--primary)" />;
  }
};

const AboutPage = () => {
  const { currentUser } = useAuth();
  const { language, setLanguage } = useAppContext();
  const [isScrolled, setIsScrolled] = useState(false);

  const isLogged = !!currentUser;
  const t = translations[language] || translations.en;
  const copy = ABOUT_COPY[language === 'am' ? 'am' : 'en'];

  useEffect(() => {
    window.scrollTo(0, 0);
    const onScroll = () => setIsScrolled((window.scrollY || 0) > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="landing-container dark-theme">
      <header className={`landing-header glass-panel ${isScrolled ? 'is-scrolled' : ''}`}>
        <Link to="/" className="logo-container" style={{ textDecoration: 'none' }}>
          <div className="logo-icon">
            <Wrench size={20} />
          </div>
          <span className="brand-wordmark">MechPro</span>
        </Link>

        <nav className="header-nav" aria-label="Primary navigation">
          <Link to="/" className="nav-link">{t.landingHome}</Link>
          <Link to="/about" className="nav-link nav-link-active">{t.landingAbout}</Link>
          <Link to="/#services" className="nav-link">{t.landingServices}</Link>
          <Link to="/#features" className="nav-link">{t.landingFeatures}</Link>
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

      <main className="about-page-main">
        <section className="about-page-hero">
          <p className="hero-brand-eyebrow">{copy.eyebrow}</p>
          <h1 className="about-page-h1">{copy.h1}</h1>
          <p className="about-page-lead">{copy.lead}</p>
          <div className="hero-cta" style={{ justifyContent: 'center' }}>
            <Link to={isLogged ? '/dashboard' : '/login'} className="btn-primary-large">
              {isLogged ? t.goToDashboard : copy.ctaPrimary} <ArrowRight size={20} />
            </Link>
            <Link to="/" className="btn-secondary-large">
              {copy.ctaSecondary}
            </Link>
          </div>
        </section>

        <section className="about-page-section">
          <div className="about-page-grid-two">
            <article className="about-text glass-panel">
              <h2>{copy.overviewTitle}</h2>
              <p>{copy.overviewP1}</p>
              <p>{copy.overviewP2}</p>
            </article>

            <article className="about-text glass-panel">
              <h2>{copy.ethiopiaTitle}</h2>
              <p>{copy.ethiopiaP1}</p>
              <p>{copy.ethiopiaP2}</p>
            </article>
          </div>
        </section>

        <section className="about-page-section">
          <div className="section-header">
            <h2>{copy.capabilitiesTitle}</h2>
          </div>
          <div className="services-grid">
            {copy.capabilities.map((item) => (
              <article key={item.title} className="service-card glass-panel">
                <h3>
                  <span className="srv-icon-badge">
                    <CapabilityIcon type={item.icon} />
                  </span>
                  {item.title}
                </h3>
                <p>{item.desc}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="about-page-section">
          <div className="about-official-card glass-panel">
            <h2>{copy.brandTitle}</h2>
            <div className="about-official-grid">
              {copy.brandItems.map((item) => (
                <div key={item.label} className="about-official-item">
                  <span className="about-official-label">{item.label}</span>
                  {item.href ? (
                    <a href={item.href} className="about-official-value">
                      {item.value}
                    </a>
                  ) : (
                    <span className="about-official-value">{item.value}</span>
                  )}
                </div>
              ))}
            </div>
            <div className="about-official-badges">
              <span><MapPin size={15} /> Ethiopia</span>
              <span><Phone size={15} /> +251 906 875 688</span>
              <span><Mail size={15} /> mechproet@gmail.com</span>
            </div>
          </div>
        </section>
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
            <Link to="/">{t.landingHome}</Link>
            <Link to="/about">{t.landingAbout}</Link>
            <Link to="/#services">{t.landingServices}</Link>
            <Link to="/#features">{t.landingFeatures}</Link>
            <Link to="/login">{t.landingLogin}</Link>
          </nav>
          <p className="footer-copyright">&copy; {new Date().getFullYear()} {t.landingFooterText}</p>
        </div>
      </footer>
    </div>
  );
};

export default AboutPage;
