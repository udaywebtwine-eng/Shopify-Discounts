"use strict";(function(){if(window.__stackupProductDiscountInit)return;window.__stackupProductDiscountInit=!0;function x(t){try{const e=document.getElementById(t);return!e||!e.textContent?null:JSON.parse(e.textContent)}catch{return null}}function S(){const t=parseFloat(window.Shopify?.currency?.rate);return Number.isFinite(t)&&t>0?t:1}function E(t){const e=(Number(t)||0)/100;try{const s=window.Shopify?.currency?.active||"USD";return new Intl.NumberFormat(document.documentElement.lang||"en-US",{style:"currency",currency:s}).format(e)}catch{return"$"+e.toFixed(2)}}function P(t){if(!t||typeof t!="object")return null;const e=String(t.discountType||t.dt||"PERCENTAGE").toUpperCase();return{id:String(t.id||t.numericId||""),numericId:String(t.numericId||t.id||""),title:String(t.title||t.t||""),status:t.status?String(t.status):"ACTIVE",discountType:e==="F"||e==="FIXED"?"FIXED":"PERCENTAGE",discountValue:Number(t.discountValue??t.dv??t.percentage??0),maxCap:Number(t.maxCap??t.mc??0)||0,applyTo:String(t.applyTo||t.apTo||"ALL").toUpperCase(),products:t.products||[],collectionProductIds:t.collectionProductIds||[],collectionHandles:t.collectionHandles||[],excludedProductIds:t.excludedProductIds||t.ex||[],startsAt:t.startsAt||t.s||null,endsAt:t.endsAt||t.e||null,showAnnouncementBar:t.showAnnouncementBar!==void 0?t.showAnnouncementBar!==!1:t.ab!==!1,announcementText:String(t.announcementText??t.at??""),announcementPages:String(t.announcementPages||t.ap||"ALL").toUpperCase(),barOnly:!!t.barOnly}}function w(t){if(!t||typeof t!="object"||t.status&&String(t.status).toUpperCase()!=="ACTIVE")return!1;const e=Date.now();if(t.startsAt){const s=Date.parse(t.startsAt);if(Number.isFinite(s)&&e<s)return!1}if(t.endsAt){const s=Date.parse(t.endsAt);if(Number.isFinite(s)&&e>=s)return!1}return!0}function b(t){return t?String(t).split("/").pop().trim():""}function I(t,e){const s=b(t);if(!s||!e||(Array.isArray(e.excludedProductIds)?e.excludedProductIds.map(b):[]).includes(s))return!1;const n=String(e.applyTo||"ALL").toUpperCase();return n==="ALL"?!0:n==="COLLECTIONS"?(Array.isArray(e.collectionProductIds)?e.collectionProductIds.map(b):[]).includes(s):n==="PRODUCTS"?(Array.isArray(e.products)?e.products.map(b):[]).includes(s):!1}function B(t,e){return!!(String(t.announcementPages||"ALL").toUpperCase()!=="TARGET"||e?.productId&&I(e.productId,t)||e?.collectionHandle&&Array.isArray(t.collectionHandles)&&t.collectionHandles.includes(e.collectionHandle))}function v(t){const e=Number(t.discountValue??t.percentage??0);return String(t.discountType||"PERCENTAGE").toUpperCase()==="FIXED"?E(e*S()*100):`${Math.min(100,Math.max(0,e))}%`}function D(){if(document.getElementById("stackup-pd-styles"))return;const t=document.createElement("style");t.id="stackup-pd-styles",t.textContent=`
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
    `,document.head.appendChild(t)}function N(t){if(t<=0)return"00:00:00";const e=Math.floor(t/1e3),s=Math.floor(e/86400),a=Math.floor(e%86400/3600),n=Math.floor(e%3600/60),l=e%60,c=d=>String(d).padStart(2,"0");return s>0?`${s}d ${c(a)}:${c(n)}:${c(l)}`:`${c(a)}:${c(n)}:${c(l)}`}function M(t){const e=`stackup_pd_dismissed_${t.numericId||t.id}`;try{return sessionStorage.getItem(e)==="1"}catch{return!1}}function O(t,e){const s=e?.announcementBar||{};if(s.enabled===!1)return;const a=(Array.isArray(t)?t:[t]).filter(r=>r&&r.showAnnouncementBar!==!1&&!M(r));if(a.length===0)return;const n=document.createElement("div");n.className="stackup-pd-bar",n.setAttribute("role","region"),n.setAttribute("aria-label","Flash Sale Announcement"),n.style.backgroundColor=s.bgColor||"#111827",n.style.color=s.textColor||"#ffffff",n.style.fontSize=`${Number(s.fontSize)||13}px`;const l=Number(s.paddingY)||10,c=s.showCloseButton!==!1;n.style.padding=`${l}px ${c?44:16}px`;const d=document.createElement("div");d.className="stackup-pd-content";const m=document.createElement("span");m.className="stackup-pd-bar-text",d.appendChild(m);let o=null;s.showCountdown!==!1&&(o=document.createElement("span"),o.className="stackup-pd-countdown",o.style.backgroundColor=s.accentColor||"#f59e0b",o.style.color=s.accentTextColor||"#111827",o.style.display="none",d.appendChild(o));let i=0,u=null,f=null,p=null,g=!1;function y(r){u&&(clearInterval(u),u=null);const h=v(r),F=r.announcementText||"Flash Sale: Save {discount} today!";if(m.textContent=F.replace(/\{discount\}/gi,h),o){const A=r.endsAt?Date.parse(r.endsAt):NaN;Number.isFinite(A)&&A>Date.now()?(o.style.display="inline-flex",o.textContent=`Ends in ${N(A-Date.now())}`,u=setInterval(()=>{const L=A-Date.now();if(L<=0){clearInterval(u),u=null,o.style.display="none";return}o.textContent=`Ends in ${N(L)}`},1e3)):o.style.display="none"}}function C(r,h){if(i=(r%a.length+a.length)%a.length,!h){y(a[i]);return}p&&clearTimeout(p),d.classList.add("is-fading"),p=setTimeout(()=>{y(a[i]),d.classList.remove("is-fading")},180)}function k(){f&&clearInterval(f),!(a.length<=1)&&(f=setInterval(()=>{!g&&!document.hidden&&C(i+1,!0)},4500))}if(a.length>1){const r=document.createElement("button");r.type="button",r.className="stackup-pd-nav",r.setAttribute("aria-label","Previous announcement"),r.textContent="\u2039",r.addEventListener("click",()=>{C(i-1,!0),k()}),n.appendChild(r)}if(n.appendChild(d),a.length>1){const r=document.createElement("button");r.type="button",r.className="stackup-pd-nav",r.setAttribute("aria-label","Next announcement"),r.textContent="\u203A",r.addEventListener("click",()=>{C(i+1,!0),k()}),n.appendChild(r),n.addEventListener("mouseenter",()=>{g=!0}),n.addEventListener("mouseleave",()=>{g=!1}),n.addEventListener("focusin",()=>{g=!0}),n.addEventListener("focusout",()=>{g=!1})}if(c){const r=document.createElement("button");r.type="button",r.className="stackup-pd-close",r.setAttribute("aria-label","Close announcement"),r.textContent="\xD7",r.addEventListener("click",()=>{u&&clearInterval(u),f&&clearInterval(f),p&&clearTimeout(p),n.remove();for(const h of a)try{sessionStorage.setItem(`stackup_pd_dismissed_${h.numericId||h.id}`,"1")}catch{}}),n.appendChild(r)}C(0,!1),k(),document.body&&document.body.prepend(n)}function $(t,e,s){const a=s?.productBadge||{};if(a.enabled===!1||!e?.productId||!I(e.productId,t))return;const n=Number(e.productPriceCents)||0;if(n<=0)return;const l=S();let c=0;const d=Number(t.discountValue??t.percentage??0);String(t.discountType||"PERCENTAGE").toUpperCase()==="FIXED"?c=d*l*100:c=n*(Math.min(100,Math.max(0,d))/100);const m=Number(t.maxCap||0);m>0&&(c=Math.min(c,m*l*100));const o=Math.max(0,n-c),i=document.querySelector("[data-product-price]")||document.querySelector(".product__info-wrapper .price")||document.querySelector(".product__price")||document.querySelector(".price");if(!i||document.querySelector(".stackup-pd-price-wrap"))return;const u=document.createElement("div");if(u.className="stackup-pd-price-wrap",a.showStrikethrough!==!1){const y=document.createElement("span");y.className="stackup-pd-compare-price",y.textContent=E(n),u.appendChild(y)}const f=document.createElement("span");f.className="stackup-pd-sale-price",f.style.color=a.salePriceColor||"#dc2626",f.textContent=E(o),u.appendChild(f);const p=document.createElement("span");p.className="stackup-pd-badge",p.style.backgroundColor=a.badgeBg||"#dc2626",p.style.color=a.badgeTextColor||"#ffffff";const g=a.badgeText||"Sale {discount}";p.textContent=g.replace(/\{discount\}/gi,v(t)),u.appendChild(p),i.insertAdjacentElement("afterend",u)}function T(){const t=x("stackup-product-discount-config"),e=Array.isArray(t)?t:Array.isArray(t?.offers)?t.offers:[],s=x("stackup-pd-product-offer"),n=[...s?(Array.isArray(s)?s:[s]).map(o=>({...o,apTo:"ALL"})):[],...e].map(P).filter(w);if(n.length===0)return;const l=x("stackup-product-discount-widget-settings")||{},c=x("stackup-pd-page-context")||{};D();const d=new Set,m=[];for(const o of n){if(o.showAnnouncementBar===!1||!B(o,c))continue;const i=String(o.numericId||o.id||o.announcementText);d.has(i)||(d.add(i),m.push(o))}if(m.length>0&&O(m,l),c?.productId){const o=n.find(i=>!i.barOnly&&I(c.productId,i));o&&$(o,c,l)}}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",T):T()})();
