import { checkIsAppEnabled } from './lib/helpers.js';
import { getStackUpCoordinator } from './lib/cartCoordinator.js';

/**
 * StackUp Bundles - App Embed Core Loader
 * Ensures global storefront classes, widget visibility, and the unified
 * sequential cart coordinator are active on themes with App Embed enabled.
 */
(function () {
  'use strict';

  function initStackUpWidgets() {
    const isEmbedActive = checkIsAppEnabled();
    const widgets = document.querySelectorAll(
      '.stackup-paired-widget, .stackup-addons-widget, .stackup-volume-widget, .stackup-bogo-container, .stackup-mix-match-widget, .stackup-cart-goal-wrapper'
    );

    if (!isEmbedActive) {
      widgets.forEach((w) => {
        if (w.dataset.isEditor === 'true') return;
        w.classList.remove('stackup-visible');
        w.style.setProperty('display', 'none', 'important');
      });
      return;
    }

    document.documentElement?.classList.add('stackup-active');
    document.body?.classList.add('stackup-active');
    window.StackUpAppEmbedActive = true;

    widgets.forEach((w) => {
      w.classList.add('stackup-visible');
      w.style.removeProperty('display');
    });

    const coordinator = getStackUpCoordinator();
    coordinator?.scheduleReconcile?.();
  }

  // Initialize singleton coordinator immediately on App Embed load
  getStackUpCoordinator();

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

