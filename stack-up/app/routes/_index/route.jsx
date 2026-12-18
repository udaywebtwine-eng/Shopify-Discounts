import { redirect, Form, useLoaderData, Link } from "react-router";
import { login } from "../../shopify.server";
import styles from "./styles.module.css";

export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>StackUp — Bundles &amp; Volume Discounts</h1>
        <p className={styles.text}>
          Create high-converting Mix &amp; Match boxes, tiered Cart Goals, BOGO,
          Volume, Paired Bundles, and Product Discounts powered by Shopify Functions.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>e.g: my-shop-domain.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Mix &amp; Match &amp; Bundles</strong>. Let shoppers build custom
            boxes or add paired &amp; selected product add-ons right on the product page.
          </li>
          <li>
            <strong>Cart Goal &amp; Volume Tiers</strong>. Drive higher average order
            value with live progress bars, free gifts, free shipping, and quantity tiers.
          </li>
          <li>
            <strong>Native Shopify Functions</strong>. Fast, theme-safe checkout
            discounts with zero script-tag slowdown.
          </li>
        </ul>
        <p style={{ margin: "1rem 0 0", fontSize: "0.9rem", color: "#64748b" }}>
          <Link to="/privacy-policy" style={{ color: "#0f172a", marginRight: "1rem" }}>
            Privacy Policy
          </Link>
          <a href="mailto:contact@webtwine.com" style={{ color: "#0f172a" }}>
            Support: contact@webtwine.com
          </a>
        </p>
      </div>
    </div>
  );
}
