"use strict";(()=>{var V="/apps/stackup/track",F="stackup_viewed_offers_v1",R="stackup_clicked_offers_v1";var K="__stackupTracker";function X(){let m=new Set,b=new Set,x=new WeakMap,w=[],C=null;function h(){try{if(typeof navigator<"u"&&navigator.webdriver===!0)return!1;let r=window.Shopify&&window.Shopify.customerPrivacy;if(r&&typeof r.analyticsProcessingAllowed=="function")return r.analyticsProcessingAllowed()!==!1}catch{}return!0}function I(r,e){try{let t=window.sessionStorage.getItem(r);if(!t)return;let o=JSON.parse(t);if(Array.isArray(o))for(let c of o)c&&e.add(String(c))}catch{}}function L(r,e){try{let t=Array.from(e).slice(-200);window.sessionStorage.setItem(r,JSON.stringify(t))}catch{}}I(F,m),I(R,b);function v(r){if(!r||r.length===0)return;if(!h()){console.log("[StackUp:Track] Skipped send (customerPrivacy disallowed)",r);return}let e=r.slice(0,20);console.log("[StackUp:Track] Sending events ->",V,e);try{fetch(V,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({events:e}),keepalive:!0,credentials:"same-origin"}).then(t=>{console.log("[StackUp:Track] Response status:",t.status,e)}).catch(t=>{console.warn("[StackUp:Track] Fetch error:",t)})}catch{}}function E(){if(C&&(clearTimeout(C),C=null),w.length!==0)for(;w.length>0;){let r=w.splice(0,20);v(r)}}function T(r){if(r==="session")return"";try{return window.location&&window.location.pathname?String(window.location.pathname):""}catch{return""}}function _(r){if(!r)return null;if(typeof r=="string"||typeof r=="number"){let e=String(r).trim();if(!e)return null;let t=T();return{baseKey:e,dedupKey:t?`${e}::${t}`:e,payload:{offerId:e}}}if(typeof r=="object"){let e=r.offerId?String(r.offerId).trim():"",t=r.productId?String(r.productId).trim():"",o=r.offerType?String(r.offerType).trim().toUpperCase():"",c=T(r.scope);if(e)return{baseKey:e,dedupKey:c?`${e}::${c}`:e,payload:{offerId:e}};if(t&&o){let n=`${o}:${t}`;return{baseKey:n,dedupKey:c?`${n}::${c}`:n,payload:{productId:t,offerType:o}}}}return null}function P(r){let e=_(r);if(!e||m.has(e.dedupKey)||!h())return;m.add(e.dedupKey),L(F,m);let t={...e.payload,type:"view"};if(console.log("[StackUp:Track] View triggered:",t),w.push(t),w.length>=20){E();return}C||(C=setTimeout(E,400))}function B(r,e){let t=_(e);if(!r||!t)return;if(m.has(t.dedupKey)){console.log("[StackUp:Track] View already counted in session:",t.dedupKey);return}let o=x.get(r);if(o&&o.has(t.dedupKey))return;if(o||(o=new Set,x.set(r,o)),o.add(t.dedupKey),console.log("[StackUp:Track] Observing widget for view:",t.payload),typeof IntersectionObserver!="function"){let n=r.getBoundingClientRect();(n.width>0||n.height>0)&&P(e);return}let c=new IntersectionObserver(n=>{for(let a of n){if(!a.isIntersecting)continue;let d=a.boundingClientRect;if(!(d.width===0&&d.height===0)){c.disconnect(),P(e);break}}},{threshold:.1});c.observe(r)}function U(r){let e=_(r);if(!e)return;if(!h()){console.log("[StackUp:Track] Cart click skipped (customerPrivacy disallowed):",e.payload);return}if(b.has(e.dedupKey)){console.log("[StackUp:Track] Cart click already counted in session:",e.payload);return}b.add(e.dedupKey),L(R,b);let t={...e.payload,type:"cart_click"};console.log("[StackUp:Track] Cart click triggered:",t),v([t])}return typeof window<"u"&&window.addEventListener("pagehide",E),{observeOfferView:B,trackCartClick:U,flushViews:E}}function M(){return typeof window>"u"?{observeOfferView:()=>{},trackCartClick:()=>{},flushViews:()=>{}}:(window[K]||(window[K]=X()),window[K])}(function(){if(window.__stackupProductDiscountInit)return;window.__stackupProductDiscountInit=!0;function m(e){try{let t=document.getElementById(e);return!t||!t.textContent?null:JSON.parse(t.textContent)}catch{return null}}function b(){let e=parseFloat(window.Shopify?.currency?.rate);return Number.isFinite(e)&&e>0?e:1}function x(e){let t=(Number(e)||0)/100;try{let o=window.Shopify?.currency?.active||"USD";return new Intl.NumberFormat(document.documentElement.lang||"en-US",{style:"currency",currency:o}).format(t)}catch{return"$"+t.toFixed(2)}}function w(e){if(!e||typeof e!="object")return null;let t=String(e.discountType||e.dt||"PERCENTAGE").toUpperCase();return{id:String(e.id||e.numericId||""),numericId:String(e.numericId||e.id||""),title:String(e.title||e.t||""),status:e.status?String(e.status):"ACTIVE",discountType:t==="F"||t==="FIXED"?"FIXED":"PERCENTAGE",discountValue:Number(e.discountValue??e.dv??e.percentage??0),maxCap:Number(e.maxCap??e.mc??0)||0,applyTo:String(e.applyTo||e.apTo||"ALL").toUpperCase(),products:e.products||[],collectionProductIds:e.collectionProductIds||[],collectionHandles:e.collectionHandles||[],excludedProductIds:e.excludedProductIds||e.ex||[],startsAt:e.startsAt||e.s||null,endsAt:e.endsAt||e.e||null,showAnnouncementBar:e.showAnnouncementBar!==void 0?e.showAnnouncementBar!==!1:e.ab!==!1,announcementText:String(e.announcementText??e.at??""),announcementPages:String(e.announcementPages||e.ap||"ALL").toUpperCase(),barOnly:!!e.barOnly}}function C(e){if(!e||typeof e!="object"||e.status&&String(e.status).toUpperCase()!=="ACTIVE")return!1;let t=Date.now();if(e.startsAt){let o=Date.parse(e.startsAt);if(Number.isFinite(o)&&t<o)return!1}if(e.endsAt){let o=Date.parse(e.endsAt);if(Number.isFinite(o)&&t>=o)return!1}return!0}function h(e){return e?String(e).split("/").pop().trim():""}function I(e,t){let o=h(e);if(!o||!t||(Array.isArray(t.excludedProductIds)?t.excludedProductIds.map(h):[]).includes(o))return!1;let n=String(t.applyTo||"ALL").toUpperCase();return n==="ALL"?!0:n==="COLLECTIONS"?(Array.isArray(t.collectionProductIds)?t.collectionProductIds.map(h):[]).includes(o):n==="PRODUCTS"?(Array.isArray(t.products)?t.products.map(h):[]).includes(o):!1}function L(e,t){return!!(String(e.announcementPages||"ALL").toUpperCase()!=="TARGET"||t?.productId&&I(t.productId,e)||t?.collectionHandle&&Array.isArray(e.collectionHandles)&&e.collectionHandles.includes(t.collectionHandle))}function v(e){let t=Number(e.discountValue??e.percentage??0);return String(e.discountType||"PERCENTAGE").toUpperCase()==="FIXED"?x(t*b()*100):`${Math.min(100,Math.max(0,t))}%`}function E(){if(document.getElementById("stackup-pd-styles"))return;let e=document.createElement("style");e.id="stackup-pd-styles",e.textContent=`
      .stackup-pd-bar {
        width: 100%;
        max-width: 100%;
        box-sizing: border-box;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        position: relative;
        z-index: 9998;
        font-family: inherit;
        line-height: 1.4;
        margin: 0;
      }
      .stackup-pd-content {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        flex-wrap: wrap;
        min-width: 0;
        max-width: 100%;
        transition: opacity 0.22s ease;
      }
      .stackup-pd-content.is-fading {
        opacity: 0;
      }
      .stackup-pd-bar-text {
        font-weight: 600;
        text-align: center;
        overflow-wrap: anywhere;
      }
      .stackup-pd-nav {
        all: unset;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        cursor: pointer;
        opacity: 0.75;
        font-size: 16px;
        line-height: 1;
        border-radius: 999px;
        user-select: none;
        color: inherit;
      }
      .stackup-pd-nav:hover,
      .stackup-pd-nav:focus-visible {
        opacity: 1;
        background: rgba(255, 255, 255, 0.14);
      }
      .stackup-pd-countdown {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 0.9em;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .stackup-pd-close {
        position: absolute;
        right: 12px;
        top: 50%;
        transform: translateY(-50%);
        background: transparent;
        border: none;
        color: inherit;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        opacity: 0.75;
        padding: 4px 6px;
      }
      .stackup-pd-close:hover { opacity: 1; }
      .stackup-pd-price-wrap {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin: 6px 0;
      }
      .stackup-pd-compare-price {
        text-decoration: line-through;
        opacity: 0.65;
        font-size: 0.95em;
      }
      .stackup-pd-sale-price {
        font-weight: 700;
        font-size: 1.15em;
      }
      .stackup-pd-badge {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
    `,document.head.appendChild(e)}function T(e){if(e<=0)return"00:00:00";let t=Math.floor(e/1e3),o=Math.floor(t/86400),c=Math.floor(t%86400/3600),n=Math.floor(t%3600/60),a=t%60,d=p=>String(p).padStart(2,"0");return o>0?`${o}d ${d(c)}:${d(n)}:${d(a)}`:`${d(c)}:${d(n)}:${d(a)}`}function _(e){let t=`stackup_pd_dismissed_${e.numericId||e.id}`;try{return sessionStorage.getItem(t)==="1"}catch{return!1}}function P(e,t){let o=t?.announcementBar||{};if(o.enabled===!1)return;let c=(Array.isArray(e)?e:[e]).filter(s=>s&&s.showAnnouncementBar!==!1&&!_(s));if(c.length===0)return;let n=document.createElement("div");n.className="stackup-pd-bar",n.setAttribute("role","region"),n.setAttribute("aria-label","Flash Sale Announcement"),n.style.backgroundColor=o.bgColor||"#111827",n.style.color=o.textColor||"#ffffff",n.style.fontSize=`${Number(o.fontSize)||13}px`;let a=Number(o.paddingY)||10,d=o.showCloseButton!==!1;n.style.padding=`${a}px ${d?44:16}px`;let p=document.createElement("div");p.className="stackup-pd-content";let y=document.createElement("span");y.className="stackup-pd-bar-text",p.appendChild(y);let i=null;o.showCountdown!==!1&&(i=document.createElement("span"),i.className="stackup-pd-countdown",i.style.backgroundColor=o.accentColor||"#f59e0b",i.style.color=o.accentTextColor||"#111827",i.style.display="none",p.appendChild(i));let u=0,l=null,g=null,f=null,S=!1;function N(s){l&&(clearInterval(l),l=null);let A=v(s),z=s.announcementText||"Flash Sale: Save {discount} today!";if(y.textContent=z.replace(/\{discount\}/gi,A),i){let O=s.endsAt?Date.parse(s.endsAt):NaN;Number.isFinite(O)&&O>Date.now()?(i.style.display="inline-flex",i.textContent=`Ends in ${T(O-Date.now())}`,l=setInterval(()=>{let H=O-Date.now();if(H<=0){clearInterval(l),l=null,i.style.display="none";return}i.textContent=`Ends in ${T(H)}`},1e3)):i.style.display="none"}let $=s?.numericId||s?.id;$&&n.isConnected&&M().observeOfferView(n,$)}function k(s,A){if(u=(s%c.length+c.length)%c.length,!A){N(c[u]);return}f&&clearTimeout(f),p.classList.add("is-fading"),f=setTimeout(()=>{N(c[u]),p.classList.remove("is-fading")},180)}function D(){g&&clearInterval(g),!(c.length<=1)&&(g=setInterval(()=>{!S&&!document.hidden&&k(u+1,!0)},4500))}if(c.length>1){let s=document.createElement("button");s.type="button",s.className="stackup-pd-nav",s.setAttribute("aria-label","Previous announcement"),s.textContent="\u2039",s.addEventListener("click",()=>{k(u-1,!0),D()}),n.appendChild(s)}if(n.appendChild(p),c.length>1){let s=document.createElement("button");s.type="button",s.className="stackup-pd-nav",s.setAttribute("aria-label","Next announcement"),s.textContent="\u203A",s.addEventListener("click",()=>{k(u+1,!0),D()}),n.appendChild(s),n.addEventListener("mouseenter",()=>{S=!0}),n.addEventListener("mouseleave",()=>{S=!1}),n.addEventListener("focusin",()=>{S=!0}),n.addEventListener("focusout",()=>{S=!1})}if(d){let s=document.createElement("button");s.type="button",s.className="stackup-pd-close",s.setAttribute("aria-label","Close announcement"),s.textContent="\xD7",s.addEventListener("click",()=>{l&&clearInterval(l),g&&clearInterval(g),f&&clearTimeout(f),n.remove();for(let A of c)try{sessionStorage.setItem(`stackup_pd_dismissed_${A.numericId||A.id}`,"1")}catch{}}),n.appendChild(s)}document.body&&document.body.prepend(n),k(0,!1),D()}function B(e,t,o){let c=o?.productBadge||{};if(c.enabled===!1||!t?.productId||!I(t.productId,e))return;let n=Number(t.productPriceCents)||0;if(n<=0)return;let a=b(),d=0,p=Number(e.discountValue??e.percentage??0);String(e.discountType||"PERCENTAGE").toUpperCase()==="FIXED"?d=p*a*100:d=n*(Math.min(100,Math.max(0,p))/100);let y=Number(e.maxCap||0);y>0&&(d=Math.min(d,y*a*100));let i=Math.max(0,n-d),u=document.querySelector("[data-product-price]")||document.querySelector(".product__info-wrapper .price")||document.querySelector(".product__price")||document.querySelector(".price");if(!u||document.querySelector(".stackup-pd-price-wrap"))return;let l=document.createElement("div");if(l.className="stackup-pd-price-wrap",c.showStrikethrough!==!1){let k=document.createElement("span");k.className="stackup-pd-compare-price",k.textContent=x(n),l.appendChild(k)}let g=document.createElement("span");g.className="stackup-pd-sale-price",g.style.color=c.salePriceColor||"#dc2626",g.textContent=x(i),l.appendChild(g);let f=document.createElement("span");f.className="stackup-pd-badge",f.style.backgroundColor=c.badgeBg||"#dc2626",f.style.color=c.badgeTextColor||"#ffffff";let S=c.badgeText||"Sale {discount}";f.textContent=S.replace(/\{discount\}/gi,v(e)),l.appendChild(f),u.insertAdjacentElement("afterend",l);let N=e.numericId||e.id;N&&M().observeOfferView(l,N)}function U(e){let t=e?.numericId||e?.id;if(!t||window.__stackupPdCartHooked)return;window.__stackupPdCartHooked=!0;let o=()=>{M().trackCartClick(t)};if(document.addEventListener("submit",c=>{let n=c.target;n&&n.action&&n.action.includes("/cart/add")&&o()}),typeof window.fetch=="function"){let c=window.fetch;window.fetch=function(n){try{let a=typeof n=="string"?n:n?.url||"";a&&(a.includes("/cart/add.js")||a.includes("/cart/add.json")||a.endsWith("/cart/add")||a.includes("/cart/add?"))&&!window._stackupInternalFetch&&o()}catch{}return c.apply(this,arguments)}}if(window.XMLHttpRequest){let c=XMLHttpRequest.prototype.open,n=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.open=function(a,d){return this._stackupPdUrl=d,c.apply(this,arguments)},XMLHttpRequest.prototype.send=function(){try{let a=this._stackupPdUrl;a&&typeof a=="string"&&a.includes("/cart/add")&&!window._stackupInternalFetch&&o()}catch{}return n.apply(this,arguments)}}}function r(){let e=m("stackup-product-discount-config"),t=Array.isArray(e)?e:Array.isArray(e?.offers)?e.offers:[],o=m("stackup-pd-product-offer"),n=[...o?(Array.isArray(o)?o:[o]).map(i=>({...i,apTo:"ALL"})):[],...t].map(w).filter(C);if(n.length===0)return;let a=m("stackup-product-discount-widget-settings")||{},d=m("stackup-pd-page-context")||{};E();let p=new Set,y=[];for(let i of n){if(i.showAnnouncementBar===!1||!L(i,d))continue;let u=String(i.numericId||i.id||i.announcementText);p.has(u)||(p.add(u),y.push(i))}if(y.length>0&&P(y,a),d?.productId){let i=n.find(u=>!u.barOnly&&I(d.productId,u));i&&(B(i,d,a),U(i))}}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",r):r()})();})();
