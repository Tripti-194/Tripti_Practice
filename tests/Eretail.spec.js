const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  return fs.readFileSync(filePath, 'utf8').split(/\r?\n/).reduce((env, line) => {
    const t = line.trim(); if (!t || t.startsWith('#')) return env; const [k, ...r] = t.split('='); env[k.trim()] = r.join('=').trim(); return env;
  }, {});
}

test('Welcome To Eretail (login flow)', async ({ page }) => {
  test.setTimeout(120000);

  // Use explicit credentials as requested
  const ORG_ID = 'vspl';
  const LOGIN_ID = 'tripti_1';
  const PASSWORD = 'sa@321';

  // Navigate directly to the login page to ensure selectors are present
  await page.goto('https://dynamic.vineretail.com/eRetailWeb/eRetailLogin.action?popup=true', { waitUntil: 'domcontentloaded' });

  // Robust helpers to pick first visible input and fill with fallbacks
  async function getFirstVisible(page, selector) {
    const loc = page.locator(selector);
    const cnt = await loc.count();
    for (let i = 0; i < cnt; i++) {
      const item = loc.nth(i);
      try { if (await item.isVisible()) return item; } catch (e) {}
    }
    return loc.first();
  }

  async function fillWithFallback(page, loc, value, docSelector, index) {
    for (let i = 0; i < 3; i++) {
      try { await loc.fill(value, { timeout: 2000 }); const v = await loc.inputValue().catch(() => ''); if (v && v.includes(value)) return true; } catch (e) {}
      try { await loc.click({ timeout: 500 }).catch(() => {}); } catch (e) {}
      await page.waitForTimeout(200);
    }
    try {
      await page.evaluate(({ sel, idx, val }) => {
        const els = Array.from(document.querySelectorAll(sel));
        if (els && els[idx]) {
          els[idx].focus();
          els[idx].value = val;
          els[idx].dispatchEvent(new Event('input', { bubbles: true }));
          els[idx].dispatchEvent(new Event('change', { bubbles: true }));
        }
      }, { sel: docSelector, idx: index || 0, val: value });
      await page.waitForTimeout(200);
      const v2 = await loc.inputValue().catch(() => ''); return v2 && v2.includes(value);
    } catch (e) { return false; }
  }

  // Use the exact selectors provided
  const orgSelector = 'input#userOrgId, input[name="userOrgId"]';
  const loginSelector = 'input#userName, input[name="userName"]';
  const passwordSelector = 'input#password';

  const orgInput = await getFirstVisible(page, orgSelector);
  const loginInput = await getFirstVisible(page, loginSelector);
  const passwordInput = await getFirstVisible(page, passwordSelector);

  await orgInput.waitFor({ state: 'visible', timeout: 15000 });
  await loginInput.waitFor({ state: 'visible', timeout: 15000 });
  await passwordInput.waitFor({ state: 'visible', timeout: 15000 });

  await fillWithFallback(page, orgInput, ORG_ID, 'input[type="text"]', 0);
  await fillWithFallback(page, loginInput, LOGIN_ID, 'input[type="text"]', 0);
  await fillWithFallback(page, passwordInput, PASSWORD, 'input[type="password"]', 0);

  // Click the Login submit (exact selector)
  const loginButton = page.locator('input[type="submit"][value="Login"][name="Login"]').first();
  await loginButton.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await loginButton.click().catch(async () => {
    // fallback: trigger click via DOM if direct click doesn't work
    await page.evaluate(() => { const b = document.querySelector('input[type="submit"][value="Login"][name="Login"]'); if (b) b.click(); });
  });

  // Wait non-strictly for either the welcome text or the shopping-bag icon
  await Promise.race([
    page.waitForSelector('text=Welcome to eRetail', { timeout: 30000 }).catch(() => null),
    page.waitForSelector('i.fa.fa-shopping-bag', { timeout: 30000 }).catch(() => null),
  ]).catch(() => null);

  // Small pause to allow next input to appear (use safe sleep in case original page closed)
  await new Promise((res) => setTimeout(res, 2000));

  // After login the app may open content in a new page or update the current one.
  // Find the page that contains the app (welcome text or shopping bag icon).
  async function findAppPage(originalPage, timeout = 30000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const pages = originalPage.context().pages();
      for (const p of pages) {
        try {
          const hasWelcome = await p.locator('text=Welcome to eRetail').count().catch(() => 0);
          const hasBag = await p.locator('i.fa.fa-shopping-bag').count().catch(() => 0);
          if (hasWelcome > 0 || hasBag > 0) return p;
        } catch (e) {}
      }
      try {
        const hasWelcomeMain = await originalPage.locator('text=Welcome to eRetail').count().catch(() => 0);
        const hasBagMain = await originalPage.locator('i.fa.fa-shopping-bag').count().catch(() => 0);
        if (hasWelcomeMain > 0 || hasBagMain > 0) return originalPage;
      } catch (e) {}
      await originalPage.waitForTimeout(300);
    }
    return originalPage;
  }

  const appPage = await findAppPage(page, 30000);

  // Helper: click the shopping bag icon (search top-level and frames)
  async function clickShoppingBag(rootPage, timeout = 8000) {
    const sel = 'i.fa.fa-shopping-bag';
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        const top = rootPage.locator(sel).first();
        if ((await top.count()) > 0) {
          try { await top.scrollIntoViewIfNeeded(); } catch (e) {}
          try { await top.click({ timeout: 2000 }); } catch (e) { await top.evaluate(el => { const b = el.closest('a,button'); if (b) b.click(); else el.click(); }); }
          return true;
        }
      } catch (e) {}
      try {
        for (const f of rootPage.frames()) {
          try {
            const frLoc = f.locator(sel).first();
            if ((await frLoc.count()) > 0) {
              try { await frLoc.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'center' })); } catch (e) {}
              try { await frLoc.click({ timeout: 2000 }); } catch (e) { await frLoc.evaluate(el => { const b = el.closest('a,button'); if (b) b.click(); else el.click(); }); }
              return true;
            }
          } catch (e) {}
        }
      } catch (e) {}
      await rootPage.waitForTimeout(300);
    }
    return false;
  }

  // Helper: open Order Enquiry by link (search top-level then frames)
  async function openOrderEnquiry(rootPage, timeout = 15000) {
    // Prefer anchor whose onclick contains orderEnquiryBS and whose visible text equals or ends with 'Order Enquiry'
    const tryClickExact = async (p) => {
      return await p.evaluate(() => {
        const els = Array.from(document.querySelectorAll('a'));
        for (const el of els) {
          const oc = el.getAttribute('onclick') || '';
          if (!oc.includes('orderEnquiryBS') && !oc.includes('openScreen("Order Enquiry"')) continue;
          const text = (el.textContent || '').trim();
          const lower = text.toLowerCase();
          if (lower === 'order enquiry' || lower.endsWith(' order enquiry')) {
            if (/master/i.test(text)) continue;
            el.click();
            return true;
          }
        }
        return false;
      }).catch(() => false);
    };

    // Try top-level exact match first
    if (await tryClickExact(rootPage)) return rootPage;

    // Try frames exact match
    for (const f of rootPage.frames()) {
      if (await tryClickExact(f)) return f;
    }

    // Fallback: click any anchor with onclick containing orderEnquiryBS (first match)
    const tryClickAny = async (p) => {
      return await p.evaluate(() => {
        const els = Array.from(document.querySelectorAll('a'));
        for (const el of els) {
          const oc = el.getAttribute('onclick') || '';
          if (oc.includes('orderEnquiryBS') || oc.includes('openScreen("Order Enquiry"')) { el.click(); return true; }
        }
        return false;
      }).catch(() => false);
    };

    if (await tryClickAny(rootPage)) return rootPage;
    for (const f of rootPage.frames()) {
      if (await tryClickAny(f)) return f;
    }

    throw new Error('Order Enquiry link not found');
  }

  // Helper: click Add New on the Order Enquiry screen (search top-level and frames)
  async function clickAddNew(rootContext, timeout = 10000) {
    const addSel = 'button:has-text("Add New"), a:has-text("Add New"), input[value="Add New"]';
    try {
      const cand = rootContext.locator(addSel).first();
      if ((await cand.count()) > 0) { await cand.scrollIntoViewIfNeeded().catch(() => {}); await cand.click().catch(() => {}); return true; }
    } catch (e) {}
    try {
      for (const f of page.frames()) {
        try {
          const cand = f.locator(addSel).first();
          if ((await cand.count()) > 0) { await cand.click().catch(() => {}); return true; }
        } catch (e) {}
      }
    } catch (e) {}
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        const cand = page.locator(addSel).first();
        if ((await cand.count()) > 0) { await cand.click().catch(() => {}); return true; }
      } catch (e) {}
      await page.waitForTimeout(300);
    }
    throw new Error('Add New button not found on Order Enquiry screen');
  }

  // Execute post-login navigation
  const bagClicked = await clickShoppingBag(appPage, 10000);
  if (!bagClicked) console.warn('shopping-bag icon not found or not clicked');
  const ctx = await openOrderEnquiry(appPage, 15000);
  await (ctx.waitForTimeout ? ctx.waitForTimeout(800) : appPage.waitForTimeout(800));

  // Give the Order Enquiry screen time to fully load
  await (ctx.waitForTimeout ? ctx.waitForTimeout(1500) : appPage.waitForTimeout(1500));

  // Try clicking the Add New label specifically: <label class="laptopView600">Add New</label>
  async function clickAddNewLabel(rootContext, timeout = 10000) {
    const sel = 'label.laptopView600:has-text("Add New")';
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        const cand = rootContext.locator(sel).first();
        if ((await cand.count()) > 0) { await cand.scrollIntoViewIfNeeded().catch(() => {}); await cand.click().catch(() => {}); return true; }
      } catch (e) {}
      // try frames
      try {
        for (const f of rootContext.frames()) {
          try {
            const cand = f.locator(sel).first();
            if ((await cand.count()) > 0) { await cand.click().catch(() => {}); return true; }
          } catch (e) {}
        }
      } catch (e) {}
      await (rootContext.waitForTimeout ? rootContext.waitForTimeout(300) : page.waitForTimeout(300));
    }
    return false;
  }

  const clickedAdd = await clickAddNewLabel(ctx, 10000);
  if (!clickedAdd) {
    // fallback to generic Add New click
    await clickAddNew(ctx, 10000).catch(() => {});
  }

  // After clicking Add New, wait for next inputs to appear (either SKU scan input or customer type select)
  await Promise.race([
    (ctx.locator('input#displaySkuScan, input[name="displaySkuScan"]').first()).waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
    (ctx.locator('select#customerType, select[name="orderMaintDTO.customerType"]').first()).waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
  ]).catch(() => null);

  // 1) Find Order Create/Edit context (page or frame) that contains customerType or displaySkuScan
  async function findOrderCreateEditContext(rootPage, timeout = 20000) {
    const selCandidates = ['h4:has-text("Order Create/Edit")', 'input#displaySkuScan', 'select#customerType, select[name="orderMaintDTO.customerType"]'];
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        for (const sel of selCandidates) {
          try { if ((await rootPage.locator(sel).count()) > 0) return rootPage; } catch (e) {}
        }
      } catch (e) {}
      try {
        for (const f of rootPage.frames()) {
          for (const sel of selCandidates) {
            try { if ((await f.locator(sel).count()) > 0) return f; } catch (e) {}
          }
        }
      } catch (e) {}
      await rootPage.waitForTimeout(300);
    }
    throw new Error('Order Create/Edit context not found');
  }

  const orderCtx = await findOrderCreateEditContext(appPage, 20000).catch(() => null);
  if (!orderCtx) throw new Error('Order Create/Edit screen not found after Add New');

  // 2) Select Customer Type = 0 (0 - B2C)
  try {
    const customerType = orderCtx.locator('select#customerType, select[name="orderMaintDTO.customerType"]').first();
    if ((await customerType.count()) > 0) {
      await customerType.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
      await customerType.selectOption({ value: '0' }).catch(async () => {
        // fallback: set via DOM
        await orderCtx.evaluate(() => { const s = document.querySelector('select#customerType, select[name="orderMaintDTO.customerType"]'); if (s) { s.value = '0'; s.dispatchEvent(new Event('change',{bubbles:true})); } }).catch(() => {});
      });
    }
  } catch (e) { console.warn('Customer Type select failed:', e); }

  // 3) Fill Customer Code = 8 and press Enter
  try {
    const custCode = orderCtx.locator('input#customerCode, input[name="orderMaintDTO.customerCode"]').first();
    await custCode.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    await custCode.fill('8').catch(() => {});
    try { await custCode.press('Enter'); } catch (e) { try { await orderCtx.keyboard.press('Enter'); } catch (e) {} }
  } catch (e) { console.warn('Customer Code fill failed:', e); }

  // 4) Click Add SKU (label text 'Add SKU')
  try {
    const addSkuSel = 'label:has-text("Add SKU"), button:has-text("Add SKU"), a:has-text("Add SKU")';
    let clicked = false;
    try { const cand = orderCtx.locator(addSkuSel).first(); if ((await cand.count()) > 0) { await cand.scrollIntoViewIfNeeded().catch(() => {}); await cand.click().catch(() => {}); clicked = true; } } catch (e) {}
    if (!clicked) {
      try {
        for (const f of orderCtx.frames()) {
          try { const cand = f.locator(addSkuSel).first(); if ((await cand.count()) > 0) { await cand.click().catch(() => {}); clicked = true; break; } } catch (e) {}
        }
      } catch (e) {}
    }
    if (!clicked) throw new Error('Add SKU element not found');
  } catch (e) { console.warn('Add SKU click failed:', e); }

  // Wait for SKU input or next input to appear
  try {
    await Promise.race([
      orderCtx.locator('input#displaySkuScan, input[name="displaySkuScan"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
      orderCtx.locator('input[name="sku"], input#sku').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
    ]).catch(() => null);
  } catch (e) {}

  // --- New steps requested by user: fill displaySkuScan, press Enter, click Add SKU by id, wait for next input ---
  try {
    // 1) Fill `displaySkuScan` with 'skutask9' and press Enter
    const skuInput = orderCtx.locator('input#displaySkuScan, input[name="displaySkuScan"]').first();
    if ((await skuInput.count()) > 0) {
      await skuInput.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
      await skuInput.fill('skutask9').catch(() => {});
      try { await skuInput.press('Enter'); } catch (e) { try { await orderCtx.keyboard.press('Enter'); } catch (e) {} }
    } else {
      // try frames
      let filled = false;
      for (const f of orderCtx.frames()) {
        try {
          const fi = f.locator('input#displaySkuScan, input[name="displaySkuScan"]').first();
          if ((await fi.count()) > 0) { await fi.fill('skutask9').catch(() => {}); await fi.press('Enter').catch(() => {}); filled = true; break; }
        } catch (e) {}
      }
      if (!filled) console.warn('displaySkuScan input not found to fill');
    }

    // 2) Click on Add SKU label with id 'orderMainForm_poMain_btn_addSKU'
    const addSkuLabel = orderCtx.locator('#orderMainForm_poMain_btn_addSKU').first();
    let clickedLabel = false;
    if ((await addSkuLabel.count()) > 0) {
      try { await addSkuLabel.scrollIntoViewIfNeeded().catch(() => {}); await addSkuLabel.click().catch(() => {}); clickedLabel = true; } catch (e) {}
    }
    if (!clickedLabel) {
      try {
        for (const f of orderCtx.frames()) {
          try { const lab = f.locator('#orderMainForm_poMain_btn_addSKU').first(); if ((await lab.count()) > 0) { await lab.click().catch(() => {}); clickedLabel = true; break; } } catch (e) {}
        }
      } catch (e) {}
    }
    if (!clickedLabel) console.warn('Add SKU label (#orderMainForm_poMain_btn_addSKU) not found/clicked');

    // 3) Wait for next input or operation to be ready (generic wait for likely selectors)
    await Promise.race([
      orderCtx.locator('input#displaySkuScan, input[name="displaySkuScan"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
      orderCtx.locator('input[name="sku"], input#sku, input[name="quantity"], input[name="qty"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
      orderCtx.locator('table#orderLines, table.order-lines').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
    ]).catch(() => null);
  } catch (e) { console.warn('Post-Add SKU sequence failed:', e); }

  // --- After SKU is added: click Confirm, find confirmation modal across pages/frames, click OK, and wait ---
  try {
    const confirmId = '#confirmButtonOrderMaintaintance';

    // 1) Click the Confirm button across pages/frames
    let clicked = false;
    for (const p of appPage.context().pages()) {
      try {
        const el = p.locator(confirmId).first();
        if ((await el.count()) > 0) { await el.scrollIntoViewIfNeeded().catch(() => {}); await el.click().catch(async () => { await p.evaluate((id) => { const b = document.querySelector(id); if (b) b.click(); }, confirmId); }); clicked = true; break; }
      } catch (e) {}
    }
    if (!clicked) {
      try { const el = orderCtx.locator(confirmId).first(); if ((await el.count()) > 0) { await el.click().catch(() => {}); clicked = true; } } catch (e) {}
      if (!clicked) {
        try { for (const f of orderCtx.frames()) { const el = f.locator(confirmId).first(); if ((await el.count()) > 0) { await el.click().catch(() => {}); clicked = true; break; } } } catch (e) {}
      }
    }

    // 2) Handle confirmation: accept native dialog quickly if present
    let handled = false;
    try {
      const dlg = await appPage.waitForEvent('dialog', { timeout: 1500 }).catch(() => null);
      if (dlg) { await dlg.accept().catch(() => {}); handled = true; }
    } catch (e) {}

    // 3) If native dialog not present, poll pages/frames for modal containing confirmation text and click OK
    if (!handled) {
      const modalTextRegex = /confirm this order|do you really want to confirm/i;
      const modalSelectors = ['div[role="dialog"]', '.modal', '.ui-dialog', '.bootbox', '.confirm', '.vex', '.swal2-container'];
      const okBtnSelectors = ['button:has-text("OK")', 'button:has-text("Ok")', 'button:has-text("Yes")', 'button:has-text("Confirm")', 'input[type="button"][value="OK"]', '.ui-dialog-buttonpane button', '.modal-footer button'];
      const deadline = Date.now() + 8000;

      async function clickOkInTarget(target) {
        for (const sel of okBtnSelectors) {
          try { const b = target.locator(sel).first(); if ((await b.count()) > 0) { await b.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {}); await b.click().catch(() => {}); return true; } } catch (e) {}
        }
        return false;
      }

      const pages = appPage.context().pages();
      while (Date.now() < deadline && !handled) {
        for (const p of pages) {
          try {
            for (const sel of modalSelectors) {
              try {
                const modal = p.locator(sel).filter({ hasText: modalTextRegex }).first();
                if ((await modal.count()) > 0) { handled = await clickOkInTarget(modal); if (handled) break; }
              } catch (e) {}
            }
            if (handled) break;
            for (const f of p.frames()) {
              try {
                for (const sel of modalSelectors) {
                  const modal = f.locator(sel).filter({ hasText: modalTextRegex }).first();
                  if ((await modal.count()) > 0) { handled = await clickOkInTarget(modal); if (handled) break; }
                }
                if (handled) break;
              } catch (e) {}
            }
            if (handled) break;
          } catch (e) {}
        }

        if (!handled) {
          try { if ((await orderCtx.locator('text=/confirm this order/i').first().count().catch(() => 0)) > 0) { handled = await clickOkInTarget(orderCtx); } } catch (e) {}
          if (!handled) {
            try { for (const f of orderCtx.frames()) { if (await clickOkInTarget(f)) { handled = true; break; } } } catch (e) {}
          }
        }

        if (handled) break;
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    // 4) Final fallback: accept any native dialog that appears
    try { const dlg2 = await appPage.waitForEvent('dialog', { timeout: 1000 }).catch(() => null); if (dlg2) { await dlg2.accept().catch(() => {}); handled = true; } } catch (e) {}

    if (!handled) console.warn('Confirmation OK button not found/clicked');

    // Short pause
    await new Promise((res) => setTimeout(res, 1500));
  } catch (e) { console.warn('Confirm sequence failed:', e); }
});
