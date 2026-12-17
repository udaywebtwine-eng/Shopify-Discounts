import { useEffect, useRef, useState } from "react";

export const meta = () => [
    { title: "Privacy Policy — StackUp" },
    {
        name: "description",
        content: "Privacy Policy for StackUp: Bundles, Volume Discounts & Upsells for Shopify.",
    },
];

// Update these values before submitting to the Shopify App Store
const APP_NAME = "StackUp";
const COMPANY_NAME = "Webtwine";
const SUPPORT_EMAIL = "contact@webtwine.com";
const LAST_UPDATED = "December 17, 2026";

const SECTIONS = [
    { id: "information-we-collect", title: "What we collect" },
    { id: "how-we-use-data", title: "How we use it" },
    { id: "data-sharing", title: "Who we share it with" },
    { id: "retention-deletion", title: "Retention & deletion" },
    { id: "security", title: "Security & transfers" },
    { id: "your-rights", title: "Your rights & DPA" },
    // { id: "changes", title: "Policy updates" },
    { id: "contact", title: "Contact us" },
];

const STORED = [
    "Store domain and access token",
    "Bundle and discount settings",
    "Order ID, total and discount amount",
    "Daily widget views and clicks",
];
const NEVER = [
    "Customer names or emails",
    "Shipping addresses or phone numbers",
    "Card or payment details",
];

const PRIVACY_POLICY_CSS = `
        html, body { margin: 0; padding: 0; }

        .pp {
          --blue: #0a0a0a;
          --blue-deep: #0a0a0a;
          --blue-tint: #ececec;
          --sun: #ffffff;
          --sun-soft: #f0f0f0;
          --ink: #0a0a0a;
          --body: #3d3d3d;
          --muted: #6b6b6b;
          --line: #dedede;
          --bg: #f6f6f6;
          --white: #ffffff;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: var(--body);
          background: var(--bg);
          min-height: 100vh;
          line-height: 1.7;
          -webkit-font-smoothing: antialiased;
        }
        .pp *, .pp *::before, .pp *::after { box-sizing: border-box; }
        .pp h1, .pp h2, .pp h3 {
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: var(--ink);
          margin: 0;
        }
        .pp a:focus-visible, .pp button:focus-visible {
          outline: 3px solid #8a8a8a;
          outline-offset: 2px;
        }

        /* progress */
        .pp-progress { position: fixed; inset: 0 0 auto 0; height: 4px; z-index: 60; pointer-events: none; mix-blend-mode: difference; }
        .pp-progress > div { height: 100%; background: #fff; transition: width 0.08s linear; }

        /* hero */
        .pp-hero { background: var(--blue); color: #fff; position: relative; overflow: hidden; }
        .pp-nav {
          max-width: 1240px; margin: 0 auto; padding: 20px 32px;
          display: flex; align-items: center; justify-content: space-between; gap: 16px;
        }
        .pp-brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 20px; letter-spacing: -0.02em; }
        .pp-logo { position: relative; width: 30px; height: 30px; }
        .pp-logo i { position: absolute; left: 0; width: 30px; height: 10px; border-radius: 4px; display: block; }
        .pp-logo i:nth-child(1) { top: 0; background: var(--sun); }
        .pp-logo i:nth-child(2) { top: 10px; background: #fff; left: 4px; }
        .pp-logo i:nth-child(3) { top: 20px; background: #8a8a8a; left: 8px; }
        .pp-nav-actions { display: flex; gap: 10px; }
        .pp-btn {
          font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; text-decoration: none;
          padding: 9px 16px; border-radius: 10px; border: 1.5px solid transparent;
          transition: background 0.15s, color 0.15s, border-color 0.15s;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .pp-btn-line { background: transparent; color: #fff; border-color: rgba(255,255,255,0.45); }
        .pp-btn-line:hover { background: rgba(255,255,255,0.12); border-color: #fff; }
        .pp-btn-sun { background: var(--sun); color: var(--ink); }
        .pp-btn-sun:hover { background: #fff; }
        .pp-btn-dark { background: var(--ink); color: #fff; }
        .pp-btn-dark:hover { background: var(--blue); }
        .pp-btn-ghost { background: var(--white); color: var(--ink); border-color: var(--line); }
        .pp-btn-ghost:hover { border-color: var(--blue); color: var(--blue); }

        .pp-hero-grid {
          max-width: 1240px; margin: 0 auto; padding: 32px 32px 64px;
          display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr); gap: 48px; align-items: center;
        }
        .pp-updated {
          display: inline-block; font-size: 14px; font-weight: 500;
          background: rgba(255,255,255,0.14); border-radius: 999px; padding: 5px 14px; margin-bottom: 22px;
        }
        .pp-hero h1 { color: #fff; font-size: clamp(40px, 6vw, 68px); line-height: 1.02; font-weight: 800; letter-spacing: -0.04em; }
        .pp-hero-sub { font-size: 18px; line-height: 1.6; color: #cfcfcf; max-width: 520px; margin: 22px 0 0; }
        .pp-hero-sub strong { color: #fff; }

        /* ledger stack */
        .pp-ledger { position: relative; padding: 0 0 26px 0; }
        .pp-ledger::before, .pp-ledger::after {
          content: ""; position: absolute; left: 14px; right: -14px; height: 100%; border-radius: 22px; z-index: 0;
        }
        .pp-ledger::before { top: 14px; background: #2a2a2a; }
        .pp-ledger::after { top: 28px; background: #444; left: 28px; right: -28px; }
        .pp-panel { position: relative; z-index: 1; border-radius: 22px; padding: 26px 28px; }
        .pp-panel + .pp-panel { margin-top: 14px; }
        .pp-panel-yes { background: #fff; color: var(--ink); }
        .pp-panel-no { background: #e2e2e2; color: var(--ink); }
        .pp-panel h3 { font-size: 19px; font-weight: 700; letter-spacing: -0.01em; margin-bottom: 12px; }
        .pp-panel ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; font-size: 15.5px; line-height: 1.45; }
        .pp-panel li { display: flex; gap: 11px; align-items: flex-start; }
        .pp-mark {
          flex: none; width: 20px; height: 20px; border-radius: 50%; margin-top: 1px;
          display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; line-height: 1;
        }
        .pp-panel-yes .pp-mark { background: var(--blue-tint); color: var(--blue); }
        .pp-panel-no .pp-mark { background: var(--ink); color: #fff; }

        /* layout */
        .pp-layout {
          max-width: 1240px; margin: 0 auto; padding: 48px 32px 72px;
          display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 48px; align-items: start;
        }
        .pp-toc { position: sticky; top: 28px; }
        .pp-toc-title { font-weight: 700; font-size: 16px; color: var(--ink); margin: 0 0 12px; }
        .pp-toc ul { list-style: none; margin: 0; padding: 0 0 0 2px; border-left: 2px solid var(--line); }
        .pp-toc button {
          display: block; width: 100%; text-align: left; background: transparent; border: none; cursor: pointer;
          font-family: inherit;
          padding: 7px 0 7px 16px; margin-left: -2px; border-left: 2px solid transparent;
          font-size: 14.5px; font-weight: 500; color: var(--muted); transition: color 0.15s, border-color 0.15s;
        }
        .pp-toc button:hover { color: var(--ink); }
        .pp-toc button.on { color: var(--blue); border-left-color: var(--blue); font-weight: 600; }

        /* content */
        .pp-main { max-width: 860px; width: 100%; }
        .pp-section { scroll-margin-top: 28px; padding-bottom: 80px; margin-bottom: 40px; border-bottom: 1px solid var(--line); }
        .pp-section:last-child { border-bottom: none; margin-bottom: 0; padding-bottom: 0; }
        .pp-section h2 { font-size: 32px; line-height: 1.12; font-weight: 800; letter-spacing: -0.03em; margin-bottom: 16px; }
        .pp-section p { margin: 0 0 14px; font-size: 17px; }
        .pp-section strong { color: var(--ink); font-weight: 600; }
        .pp-section code {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 14px;
          background: var(--blue-tint); color: var(--blue-deep); padding: 2px 7px; border-radius: 6px;
        }
        .pp-list { list-style: none; margin: 18px 0 0; padding: 0; display: grid; gap: 14px; }
        .pp-list li { position: relative; padding-left: 28px; font-size: 16.5px; }
        .pp-list li::before {
          content: ""; position: absolute; left: 0; top: 0.62em; width: 12px; height: 6px; border-radius: 2px; background: var(--blue);
          box-shadow: 4px 7px 0 -1px #9a9a9a;
        }

        .pp-group { margin-top: 40px; }
        .pp-group-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 2px solid var(--ink); }
        .pp-group-head h3 { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }
        .pp-role-tag { font-size: 13px; font-weight: 600; padding: 3px 12px; border-radius: 999px; }
        .pp-role-tag.solid { background: var(--ink); color: #fff; }
        .pp-role-tag.outline { border: 1.5px solid var(--ink); color: var(--ink); }
        .pp-rows { margin: 0; }
        .pp-row { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 28px; padding: 20px 0;}
        .pp-row dt { font-weight: 600; color: var(--ink); font-size: 16.5px; line-height: 1.45; }
        .pp-row dd { margin: 0; font-size: 16.5px; line-height: 1.7; }

        .pp-tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 22px; }
        .pp-tile { background: var(--white); border: 1px solid var(--line); border-radius: 16px; padding: 20px; }
        .pp-tile h3 { font-size: 17px; font-weight: 700; margin-bottom: 6px; }
        .pp-tile p { font-size: 15px; margin: 0; line-height: 1.6; }
        .pp-tile-never { background: var(--ink); border-color: var(--ink); }
        .pp-tile-never h3 { color: #fff; }
        .pp-tile-never p { color: #c9cae0; }

        .pp-flow { list-style: none; margin: 24px 0 0; padding: 0; display: grid; gap: 0; }
        .pp-flow li { position: relative; padding: 0 0 26px 44px; }
        .pp-flow li:last-child { padding-bottom: 0; }
        .pp-flow li::before {
          content: ""; position: absolute; left: 6px; top: 24px; bottom: 0; width: 2px; background: var(--line);
        }
        .pp-flow li:last-child::before { display: none; }
        .pp-flow li::after {
          content: ""; position: absolute; left: 0; top: 6px; width: 14px; height: 14px; border-radius: 50%;
          background: var(--white); border: 4px solid var(--blue);
        }
        .pp-flow li:last-child::after { background: var(--ink); border-color: var(--ink); }
        .pp-flow h3 { font-size: 18px; font-weight: 700; margin-bottom: 4px; }
        .pp-flow p { font-size: 16px; margin: 0; }

        .pp-cta {
          margin-top: 26px; background: var(--blue); border-radius: 22px; padding: 32px 34px; color: #fff;
          display: flex; align-items: center; justify-content: space-between; gap: 22px; flex-wrap: wrap;
        }
        .pp-cta h3 { color: #fff; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
        .pp-cta p { margin: 4px 0 0; color: #cfcfcf; font-size: 16px; }
        .pp-cta-actions { display: flex; gap: 10px; flex-wrap: wrap; }

        .pp-footer { border-top: 1px solid var(--line); padding: 26px 28px; text-align: center; font-size: 14px; color: var(--muted); }

        @media (max-width: 920px) {
          .pp-hero-grid { grid-template-columns: 1fr; gap: 44px; padding-bottom: 64px; }
          .pp-layout { grid-template-columns: 1fr; gap: 28px; padding-top: 32px; }
          .pp-toc { position: static; }
          .pp-toc ul { display: flex; flex-wrap: wrap; gap: 8px; border: none; padding: 0; }
          .pp-toc button { border: 1.5px solid var(--line); border-radius: 999px; padding: 6px 13px; margin: 0; font-size: 14px; background: var(--white); width: auto; }
          .pp-toc button.on { border-color: var(--blue); background: var(--blue-tint); }
        }
        @media (max-width: 720px) {
          .pp-tiles { grid-template-columns: 1fr; }
          .pp-row { grid-template-columns: 1fr; gap: 4px; padding: 16px 0; }
          .pp-section h2 { font-size: 27px; }
          .pp-cta { padding: 26px 22px; }
          .pp-nav, .pp-hero-grid, .pp-layout { padding-left: 18px; padding-right: 18px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .pp * { transition: none !important; }
        }
`;

export default function PrivacyPolicy() {
    const [activeId, setActiveId] = useState(SECTIONS[0].id);
    const [progress, setProgress] = useState(0);
    const scrollLockRef = useRef(null);

    useEffect(() => {
        const onScroll = () => {
            const max = document.documentElement.scrollHeight - window.innerHeight;
            setProgress(max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0);
            if (scrollLockRef.current) {
                if (Date.now() < scrollLockRef.current.until) {
                    return;
                }
                scrollLockRef.current = null;
            }
            if (max > 0 && window.scrollY >= max - 4) {
                setActiveId(SECTIONS[SECTIONS.length - 1].id);
                return;
            }
            for (let i = SECTIONS.length - 1; i >= 0; i--) {
                const el = document.getElementById(SECTIONS[i].id);
                if (el && el.getBoundingClientRect().top <= 140) {
                    setActiveId(SECTIONS[i].id);
                    break;
                }
            }
        };
        const onScrollEnd = () => {
            scrollLockRef.current = null;
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("scrollend", onScrollEnd, { passive: true });
        onScroll();
        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("scrollend", onScrollEnd);
        };
    }, []);

    const goTo = (e, id) => {
        e.preventDefault();
        e.stopPropagation();
        scrollLockRef.current = { id, until: Date.now() + 900 };
        setActiveId(id);
        const el = document.getElementById(id);
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.pageYOffset - 28;
        window.scrollTo({ top, behavior: "smooth" });
        if (window.history?.replaceState) {
            window.history.replaceState(null, "", `#${id}`);
        }
    };

    return (
        <div className="pp">
            <style dangerouslySetInnerHTML={{ __html: PRIVACY_POLICY_CSS }} />

            <div className="pp-progress" aria-hidden="true">
                <div style={{ width: `${progress}%` }} />
            </div>

            {/* Hero */}
            <header className="pp-hero">
                <nav className="pp-nav" aria-label="Page header">
                    <div className="pp-brand">
                        <span className="pp-logo" aria-hidden="true"><i /><i /><i /></span>
                        {APP_NAME}
                    </div>
                    <div className="pp-nav-actions">
                        <a className="pp-btn pp-btn-sun" href={`mailto:${SUPPORT_EMAIL}`}>
                            Email support
                        </a>
                    </div>
                </nav>

                <div className="pp-hero-grid">
                    <div>
                        <span className="pp-updated">Last updated {LAST_UPDATED}</span>
                        <h1>Privacy Policy</h1>
                        <p className="pp-hero-sub">
                            How {COMPANY_NAME} collects, uses, stores and protects information when you install
                            or use the <strong>{APP_NAME}</strong> Shopify app. We never sell merchant or
                            customer data, and we don&rsquo;t store customer personal details.
                        </p>
                    </div>

                    <div className="pp-ledger" aria-label="Summary of data handled">
                        <section className="pp-panel pp-panel-yes">
                            <h3>What {APP_NAME} stores</h3>
                            <ul>
                                {STORED.map((t) => (
                                    <li key={t}><span className="pp-mark" aria-hidden="true">✓</span>{t}</li>
                                ))}
                            </ul>
                        </section>
                        <section className="pp-panel pp-panel-no">
                            <h3>What {APP_NAME} never stores</h3>
                            <ul>
                                {NEVER.map((t) => (
                                    <li key={t}><span className="pp-mark" aria-hidden="true">✕</span>{t}</li>
                                ))}
                            </ul>
                        </section>
                    </div>
                </div>
            </header>

            <div className="pp-layout">
                <aside className="pp-toc" aria-label="Table of contents">
                    <p className="pp-toc-title">On this page</p>
                    <ul>
                        {SECTIONS.map((s) => (
                            <li key={s.id}>
                                <button
                                    type="button"
                                    onClick={(e) => goTo(e, s.id)}
                                    className={activeId === s.id ? "on" : ""}
                                    aria-current={activeId === s.id ? "true" : undefined}
                                >
                                    {s.title}
                                </button>
                            </li>
                        ))}
                    </ul>
                </aside>

                <main className="pp-main">
                    <section id="information-we-collect" className="pp-section">
                        <h2>What we collect</h2>
                        <p>
                            When you install and use {APP_NAME}, we handle data in two roles: as a{" "}
                            <strong>Data Controller</strong> for your merchant account, and as a{" "}
                            <strong>Data Processor</strong> acting on your behalf for your store&rsquo;s customers.
                        </p>

                        <div className="pp-group">
                            <div className="pp-group-head">
                                <h3>Data about you, the merchant</h3>
                                <span className="pp-role-tag solid">We act as Data Controller</span>
                            </div>
                            <dl className="pp-rows">
                                <div className="pp-row">
                                    <dt>Store &amp; account data</dt>
                                    <dd>
                                        Your store domain (<code>.myshopify.com</code>), offline OAuth access token,
                                        granted permission scopes, currency, timezone, and active theme ID needed to
                                        connect to your Shopify store.
                                    </dd>
                                </div>
                                <div className="pp-row">
                                    <dt>Catalog &amp; offer settings</dt>
                                    <dd>
                                        Product and collection IDs, titles, prices, variants, and the discount rules you
                                        create, plus widget design settings saved in Shopify metafields.
                                    </dd>
                                </div>
                                <div className="pp-row">
                                    <dt>Billing data</dt>
                                    <dd>
                                        Your {APP_NAME} subscription status and usage-based billing records. Shopify
                                        processes all payments, so we never receive or store credit card or bank details.
                                    </dd>
                                </div>
                                <div className="pp-row">
                                    <dt>Support conversations</dt>
                                    <dd>Messages or emails you send our support team.</dd>
                                </div>
                            </dl>
                        </div>

                        <div className="pp-group">
                            <div className="pp-group-head">
                                <h3>Data about your customers</h3>
                                <span className="pp-role-tag outline">We act as Data Processor</span>
                            </div>
                            <dl className="pp-rows">
                                <div className="pp-row">
                                    <dt>Order attribution data</dt>
                                    <dd>
                                        When an order qualifies for a {APP_NAME} offer, we record non-personal
                                        attribution metrics: Shopify order ID, order number (e.g. <code>#1001</code>),
                                        currency, order total, discount amount, and purchased line items. We use them for
                                        analytics and usage billing.
                                    </dd>
                                </div>
                                <div className="pp-row">
                                    <dt>Storefront interaction counts &amp; storage</dt>
                                    <dd>
                                        Aggregate daily widget views and &ldquo;Add to cart&rdquo; clicks per offer.
                                        Browser <code>sessionStorage</code> is used only to avoid counting duplicate
                                        views in one session, and request IP/User-Agent headers are checked transiently
                                        in memory only for bot filtering and rate limiting (never saved to our database).{" "}
                                        {APP_NAME} does <strong>not</strong> use third-party advertising cookies, and does{" "}
                                        <strong>not</strong> collect or store customer names, emails, shipping
                                        addresses, phone numbers, or payment details.
                                    </dd>
                                </div>
                            </dl>
                        </div>
                    </section>

                    <section id="how-we-use-data" className="pp-section">
                        <h2>How we use it</h2>
                        <p>We use your information only to deliver and support the app:</p>
                        <ul className="pp-list">
                            <li>Display offer widgets on your storefront and apply automatic discounts at checkout.</li>
                            <li>Verify whether the {APP_NAME} app embed and theme blocks are enabled in your theme.</li>
                            <li>Show offer views, clicks, orders, and revenue analytics in your dashboard.</li>
                            <li>Calculate usage-based billing cycles and sync your subscription with Shopify.</li>
                            <li>Provide customer support and troubleshoot issues when you contact us.</li>
                        </ul>
                    </section>

                    <section id="data-sharing" className="pp-section">
                        <h2>Who we share it with</h2>
                        <p>
                            We do <strong>not</strong> sell, rent, or share merchant or customer data for
                            advertising or marketing. Data is shared only with the service providers needed to run
                            the app, and where the law requires it.
                        </p>
                        <div className="pp-tiles">
                            <div className="pp-tile">
                                <h3>Shopify</h3>
                                <p>
                                    Data exchanged with Shopify APIs and stored in Shopify metafields for discounts,
                                    theme widgets, and billing.
                                </p>
                            </div>
                            <div className="pp-tile">
                                <h3>Hosting &amp; database</h3>
                                <p>
                                    Encrypted infrastructure that hosts the app and stores offer settings and
                                    analytics.
                                </p>
                            </div>
                            <div className="pp-tile">
                                <h3>Legal requests</h3>
                                <p>Disclosures required by applicable law or valid legal process.</p>
                            </div>
                        </div>
                    </section>

                    <section id="retention-deletion" className="pp-section">
                        <h2>Retention &amp; deletion</h2>
                        <p>
                            We keep your data only while your store uses {APP_NAME}, or as long as needed to
                            provide the service. This is what happens when you uninstall:
                        </p>
                        <ol className="pp-flow">
                            <li>
                                <h3>You uninstall the app</h3>
                                <p>
                                    Shopify&rsquo;s <code>app/uninstalled</code> webhook immediately removes your
                                    store&rsquo;s operational data (sessions, offers, order usage, and daily
                                    analytics), keeping only billing cycle state in case you reinstall.
                                </p>
                            </li>
                            <li>
                                <h3>Shopify sends a redaction request</h3>
                                <p>
                                    We support the mandatory privacy webhooks <code>customers/data_request</code>,{" "}
                                    <code>customers/redact</code>, and <code>shop/redact</code>. Since we store no
                                    customer PII, customer requests are acknowledged with no personal records held.
                                </p>
                            </li>
                            <li>
                                <h3>All remaining store data is deleted</h3>
                                <p>
                                    Following Shopify&rsquo;s <code>shop/redact</code> webhook (48 hours after
                                    uninstallation), any remaining billing records for your store are permanently
                                    deleted from our database.
                                </p>
                            </li>
                        </ol>
                    </section>

                    <section id="security" className="pp-section">
                        <h2>Security &amp; transfers</h2>
                        <p>
                            All traffic between Shopify, your browser, and our servers is encrypted in transit
                            with HTTPS/TLS. OAuth tokens and store records are kept in a secured database with
                            restricted access.
                        </p>
                        <p>
                            Because our cloud hosting infrastructure may operate in multiple regions, store and
                            attribution data may be processed outside your country. Where required, we rely on
                            appropriate contractual and technical safeguards to protect your data.
                        </p>
                    </section>

                    <section id="your-rights" className="pp-section">
                        <h2>Your rights &amp; DPA</h2>
                        <p>
                            Depending on your region (including the EEA, UK, and California), you and your
                            customers have the right to access, correct, export, or request deletion of personal
                            data under GDPR, UK GDPR, and CCPA/CPRA. Merchants can trigger customer data or
                            deletion requests directly in Shopify Admin, or contact us using the email below.
                        </p>
                        <ul className="pp-list">
                            <li>
                                <strong>Data Processing Terms (DPA):</strong> For storefront and order attribution
                                data processed on your behalf, you remain the Data Controller and {COMPANY_NAME} acts
                                strictly as your Data Processor following your instructions in the app.
                            </li>
                            <li>
                                <strong>Children&rsquo;s privacy:</strong> {APP_NAME} is a business-to-business tool
                                for Shopify merchants and is not directed at children under 16.
                            </li>
                        </ul>
                    </section>

                    {/* <section id="changes" className="pp-section">
                        <h2>Policy updates</h2>
                        <p>
                            We may update this Privacy Policy to reflect operational, legal, or regulatory
                            changes. Updates are posted on this page with a revised &ldquo;Last updated&rdquo;
                            date.
                        </p>
                    </section> */}

                    <section id="contact" className="pp-section">
                        <h2>Contact us</h2>
                        <p>Questions about this Privacy Policy or how {APP_NAME} handles data? Reach out anytime.</p>
                        <div className="pp-cta">
                            <div>
                                <h3>{COMPANY_NAME}</h3>
                                <p>Privacy &amp; merchant support: {SUPPORT_EMAIL}</p>
                            </div>
                            <div className="pp-cta-actions">
                                <a href={`mailto:${SUPPORT_EMAIL}`} className="pp-btn pp-btn-sun">
                                    Send email
                                </a>
                            </div>
                        </div>
                    </section>
                </main>
            </div>

            <footer className="pp-footer">
                &copy; {new Date().getFullYear()} {COMPANY_NAME}. All rights reserved.
            </footer>
        </div>
    );
}
