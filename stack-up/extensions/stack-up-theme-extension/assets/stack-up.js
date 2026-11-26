/**
 * StackUp Bundles - App Embed Core Loader
 * All widget modules (volume.js, paired.js, selected.js, bogo.js, mix-match.js, cart-goal.js)
 * are self-contained and handle their own interactivity and lifecycle.
 */

(function () {
  'use strict';

  function checkIsAppEnabled() {
    return !!(
      document.querySelector('[data-stackup-embed-active]') ||
      window.StackUpAppEmbedActive === true ||
      document.documentElement.classList.contains('stackup-active') ||
      (document.body && document.body.classList.contains('stackup-active'))
    );
  }

  function initStackUpWidgets() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll(
      '.stackup-paired-widget, .stackup-volume-widget, .stackup-bogo-container, .stackup-cart-goal-wrapper'
    );

    if (!isEmbedActive) {
      widgets.forEach((w) => {
        w.classList.remove('stackup-visible');
        w.style.setProperty('display', 'none', 'important');
      });
      return;
    }

    widgets.forEach((w) => {
      w.classList.add('stackup-visible');
      w.style.removeProperty('display');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initStackUpWidgets);
  } else {
    initStackUpWidgets();
  }
  window.addEventListener('load', initStackUpWidgets);

  document.addEventListener('shopify:section:load', initStackUpWidgets);
  document.addEventListener('shopify:section:select', initStackUpWidgets);
  document.addEventListener('shopify:block:select', initStackUpWidgets);
  document.addEventListener('shopify:block:deselect', initStackUpWidgets);
})();
