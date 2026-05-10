const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

const screenshotDir = path.join(__dirname, '..', 'playwright-report', 'screenshots');
if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) throw new Error(`.env file not found at ${filePath}`);
  return fs.readFileSync(filePath, 'utf8').split(/\r?\n/).reduce((env, line) => {
    const t = line.trim(); if (!t || t.startsWith('#')) return env; const [k, ...r] = t.split('='); env[k.trim()] = r.join('=').trim(); return env;
  }, {});
}

const env = loadEnv(path.join(__dirname, '..', '.env'));
const ORG_ID = env.ORG_ID, LOGIN_ID = env.LOGIN_ID, PASSWORD = env.PASSWORD;
if (!ORG_ID || !LOGIN_ID || !PASSWORD) throw new Error('Please set ORG_ID, LOGIN_ID, and PASSWORD in the .env file.');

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

async function findOrderCreateEditFrame(page, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const f of page.frames()) {
      try {
        if ((await f.locator('h4:has-text("Order Create/Edit")').count()) > 0) return f;
        if ((await f.locator('input#displaySkuScan').count()) > 0) return f;
        if ((await f.locator('select#customerType').count()) > 0) return f;
      } catch (e) {}
    }
    // also check top-level document for the same indicators
    try {
      if ((await page.locator('h4:has-text("Order Create/Edit")').count()) > 0) return page;
      if ((await page.locator('input#displaySkuScan').count()) > 0) return page;
      if ((await page.locator('select#customerType').count()) > 0) return page;
    } catch (e) {}
    try { await page.waitForTimeout(500); } catch (e) { throw new Error('page closed'); }
  }
  throw new Error('Order Create/Edit iframe not found');
}

async function clickShoppingBag(page, timeout = 8000) {
  const sel = 'i.fa.fa-shopping-bag';
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const top = page.locator(sel).first();
      if ((await top.count()) > 0) {
        const handle = await top.elementHandle().catch(() => null);
        if (handle) {
          try { await handle.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'center' })); } catch (e) {}
          const newPagePromise = page.context().waitForEvent('page', { timeout: 2000 }).catch(() => null);
          try { await handle.evaluate(el => { const b = el.closest('a,button'); if (b) b.click(); else el.click(); }); } catch (e) {}
          const newPage = await newPagePromise;
          if (newPage) { await newPage.waitForLoadState('domcontentloaded').catch(() => {}); return newPage; }
          await page.waitForTimeout(500).catch(() => {});
          return page;
        }
      }
    } catch (e) {}

    try {
      for (const f of page.frames()) {
        try {
          const frLoc = f.locator(sel).first();
          if ((await frLoc.count()) > 0) {
            const handle = await frLoc.elementHandle().catch(() => null);
            if (handle) {
              try { await handle.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'center' })); } catch (e) {}
              const newPagePromise = page.context().waitForEvent('page', { timeout: 2000 }).catch(() => null);
              try { await handle.evaluate(el => { const b = el.closest('a,button'); if (b) b.click(); else el.click(); }); } catch (e) {}
              const newPage = await newPagePromise;
              if (newPage) { await newPage.waitForLoadState('domcontentloaded').catch(() => {}); return newPage; }
              await page.waitForTimeout(500).catch(() => {});
              return page;
            }
          }
        } catch (e) {}
      }
    } catch (e) {}

    await page.waitForTimeout(400);
  }
  try { const dump = await page.content(); fs.writeFileSync(path.join(screenshotDir, `shopping-bag-not-clicked-${Date.now()}.html`), dump); } catch (e) {}
  return null;
}

test.afterEach(async ({ page }, testInfo) => {
  const errLog = path.join(__dirname, '..', 'error.md');
  const details = [];

  if (testInfo.status !== 'passed') {
    details.push(`\n## ${testInfo.title} - ${new Date().toISOString()}`);
    details.push(`Status: ${testInfo.status}`);
    if (testInfo.error) details.push(`Error: ${testInfo.error.message || testInfo.error}`);

    // Capture console logs if available
    const logs = (page && page._consoleLogs) ? page._consoleLogs : [];
    if (logs.length) {
      details.push('Console Logs:');
      logs.forEach(log => details.push(`- ${log}`));
    }

    // Capture DOM dump if possible
    try {
      const html = await page.content().catch(() => '');
      if (html) {
        const dumpPath = path.join(screenshotDir, `fail-dom-${Date.now()}.html`);
        fs.writeFileSync(dumpPath, html);
        details.push(`DOM dump: ${dumpPath}`);
      }
    } catch (e) {
      details.push('Failed to capture DOM dump.');
    }

    fs.appendFileSync(errLog, details.join('\n') + '\n');
  }
});

test('Login to eRetail', async ({ page }) => {
  test.setTimeout(120000);
  page.on('console', m => { try { console.log('PAGE LOG >', m.type(), m.text()); } catch (e) {} });
  page.on('dialog', async dialog => { try { const msg = dialog.message ? dialog.message() : ''; const lower = (msg||'').toLowerCase(); if (lower.includes('confirm') || /are you sure/i.test(msg) || lower.includes('do you really want')) await dialog.accept().catch(() => {}); else await dialog.dismiss().catch(() => {}); } catch (e) {} });
  page.context().on('page', p => { try { console.log('CONTEXT EVENT > new page:', p.url ? p.url() : '<unknown>'); } catch (e) {} });

  try {
    console.log('Navigating to login page...');
    await page.goto('https://dynamic.vineretail.com/eRetailWeb/eRetailLogin.action?popup=true');

    const orgInput = page.locator('input#orgId, input[name="orgId"], input[type="text"]:visible').first();
    const loginInput = page.locator('input#loginId, input[name="loginId"], input[type="text"]:visible').nth(1);
    const passwordInput = page.locator('input#password, input[name="password"], input[type="password"]:visible').first();
    const loginButton = page.getByRole('button', { name: /login/i }).first();

    await orgInput.waitFor({ state: 'visible', timeout: 10000 });
    await loginInput.waitFor({ state: 'visible', timeout: 10000 });
    await passwordInput.waitFor({ state: 'visible', timeout: 10000 });
    await loginButton.waitFor({ state: 'visible', timeout: 10000 });

    console.log('Filling credentials...');
    await fillWithFallback(page, orgInput, ORG_ID, 'input[type="text"]', 0);
    await fillWithFallback(page, loginInput, LOGIN_ID, 'input[type="text"]', 1);
    await fillWithFallback(page, passwordInput, PASSWORD, 'input[type="password"]', 0);
    try { await loginButton.click().catch(() => {}); await Promise.race([ page.waitForNavigation({ timeout: 8000 }).catch(() => null), page.waitForTimeout(1000) ]); } catch (e) { console.warn('Login click failed:', e && e.message ? e.message : e); }

    // Wait for Welcome page and shopping-bag icon to become available
    try {
      await page.waitForSelector('text=Welcome to eRetail', { timeout: 20000 }).catch(() => null);
      await page.waitForSelector('i.fa.fa-shopping-bag', { timeout: 20000 }).catch(() => null);
      await clickShoppingBag(page).catch(() => null);
      await page.waitForTimeout(1000);
    } catch (e) { console.warn('Post-login wait or shopping-bag click failed:', e && e.message ? e.message : e); }

    try { const addNew = page.locator('button:has-text("Add New"), a:has-text("Add New"), input[value="Add New"]'); if ((await addNew.count()) > 0) await addNew.first().click().catch(() => {}); } catch (e) {}

    let orderCreateEditFrame = null;
    try {
      // Try clicking likely navigation menu items to open Order Create/Edit if present
      const navSelectors = [
        'a:has-text("Order Create/Edit")', 'a:has-text("Order")', 'button:has-text("Order")', 'text=Order Create/Edit', 'text=Order Create'
      ];
      for (const sel of navSelectors) {
        try {
          const cand = page.locator(sel);
          if ((await cand.count()) > 0) { await cand.first().click().catch(() => {}); await page.waitForTimeout(700); }
        } catch (e) {}
      }
      orderCreateEditFrame = await findOrderCreateEditFrame(page, 25000);
    } catch (e) { try { if (page && typeof page.isClosed === 'function' && !page.isClosed()) { const dump = await page.content(); fs.writeFileSync(path.join(screenshotDir, `order-create-edit-not-opened-${Date.now()}.html`), dump); } } catch (e2) {} throw e; }

    try {
      const customerTypeSelect = orderCreateEditFrame.locator('select#customerType, select[name="orderMaintDTO.customerType"]');
      await customerTypeSelect.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
      await customerTypeSelect.selectOption({ value: '0' }).catch(() => {});
    } catch (e) { console.warn('Customer Type select not found or select failed'); }

    try { const customerCodeInput = orderCreateEditFrame.locator('input#customerCode, input[name="orderMaintenanceDTO.customerCode"]'); await customerCodeInput.waitFor({ state: 'visible', timeout: 10000 }); await customerCodeInput.fill('8').catch(() => {}); } catch (e) { console.warn('Customer code input not found'); }

    try {
      const orderCreateEditFrameSafe = orderCreateEditFrame || page;
      const addSkuCandidates = orderCreateEditFrameSafe.locator('button#addSKUBtn, button#skuAddinG, button[name="skuAddinG"], label#orderMainForm_poMain_btn_addSKU, button:has-text("Add SKU")');
      let clicked = false;
      try { const cnt = await addSkuCandidates.count(); for (let i = 0; i < cnt; i++) { const c = addSkuCandidates.nth(i); try { if (await c.isVisible()) { await c.click().catch(() => {}); clicked = true; break; } } catch (e) {} } } catch (e) {}
      if (!clicked) { try { await addSkuCandidates.first().waitFor({ state: 'visible', timeout: 8000 }); await addSkuCandidates.first().click().catch(() => {}); clicked = true; } catch (e) {} }

      if (clicked) {
        let targetContext = null;
        try { for (const f of page.frames()) { try { if ((await f.locator('input#displaySkuScan, input[name="displaySkuScan"]').count()) > 0) { targetContext = f; break; } } catch (e) {} } } catch (e) {}
        if (!targetContext) { try { if ((await orderCreateEditFrameSafe.locator('input#displaySkuScan, input[name="displaySkuScan"]').count()) > 0) targetContext = orderCreateEditFrameSafe; } catch (e) {} }
        if (!targetContext) targetContext = page;

        try {
          const displaySkuInput = targetContext.locator('input#displaySkuScan, input[name="displaySkuScan"]');
          if ((await displaySkuInput.count()) > 0) {
            await displaySkuInput.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
            await displaySkuInput.click().catch(() => {});
            await displaySkuInput.fill('skutask9').catch(() => {});
            try { await displaySkuInput.press('Enter'); } catch (e) { try { await page.keyboard.press('Enter'); } catch (e) {} }

            try {
              const clickedId = await page.evaluate(() => { const el = document.getElementById('orderMainForm_poMain_btn_addSKU'); if (el) { el.click(); return true; } return false; }).catch(() => false);
              if (!clickedId) { try { const cand2 = orderCreateEditFrameSafe.locator('label#orderMainForm_poMain_btn_addSKU, button:has-text("Add SKU"), button:has-text("OK")'); if ((await cand2.count()) > 0) await cand2.first().click().catch(() => {}); } catch (e) {} }
            } catch (e) {}

            try {
              let confClicked = false;
              try { const conf = orderCreateEditFrameSafe.locator('label.laptopView600:has-text("Confirm")'); if ((await conf.count()) > 0) { await conf.first().click().catch(() => {}); confClicked = true; } } catch (e) {}
              if (!confClicked) { try { for (const f of page.frames()) { try { const c = f.locator('label.laptopView600:has-text("Confirm")'); if ((await c.count()) > 0) { await c.first().click().catch(() => {}); confClicked = true; break; } } catch (e) {} } } catch (e) {} }
              if (!confClicked) { try { const tried = await page.evaluate(() => { const els = Array.from(document.querySelectorAll('label.laptopView600')); const el = els.find(e => e.textContent && e.textContent.trim() === 'Confirm'); if (el) { el.click(); return true; } return false; }).catch(() => false); if (tried) confClicked = true; } catch (e) {} }
              if (confClicked) { const dialog = await page.waitForEvent('dialog', { timeout: 5000 }).catch(() => null); if (dialog) { await dialog.accept().catch(() => {}); } else { try { const ok = page.locator('button:has-text("OK"), input[value="OK"], a:has-text("OK")'); if ((await ok.count()) > 0) await ok.first().click().catch(() => {}); } catch (e) {} } }
            } catch (e) { console.warn('Confirm step error:', e && e.message ? e.message : e); }

            await page.waitForTimeout(10000);
          }
        } catch (e) { console.warn('displaySkuScan handling error:', e && e.message ? e.message : e); }
      }
    } catch (err) { console.error('SKU flow failed:', err && err.message ? err.message : err); const dump = await page.content(); fs.writeFileSync(path.join(screenshotDir, `sku-flow-error-dom-${Date.now()}.html`), dump); throw err; }

  } catch (error) {
    console.error('Login test failed:', error && error.message ? error.message : error);
    try { if (page && !page.isClosed && !page.isClosed()) await page.screenshot({ path: `${screenshotDir}/login-failure-${Date.now()}.png`, fullPage: true }); } catch (sErr) { console.warn('screenshot failed:', sErr && sErr.message ? sErr.message : sErr); }
    throw error;
  }
});