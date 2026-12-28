/**
 * "Copy my Amazon list": the helper a staff member keeps in their bookmarks bar.
 *
 * It is the only code that ever touches Amazon, and it runs in the staff member's
 * own browser, on a list page they have already opened. It reads the page that is
 * on screen, shows what it found, and puts it on the clipboard when they press
 * Copy. It sends nothing anywhere: no request is made by this code.
 *
 * The two pieces below are plain JavaScript kept as text, because they run on
 * Amazon's page and not in the Hub. They are written to be read:
 *
 *   EXTRACTOR_SOURCE   a function (document, pageAddress) → { v, source, title, items }.
 *                      It does not depend on one page layout. It looks for every link
 *                      to a product (/dp/CODE, /gp/product/CODE, /gp/aw/d/CODE), groups
 *                      the links by product code, and takes the name and the picture
 *                      from around the link.
 *   RUNNER_SOURCE      scrolls to the end of the list so every product loads, runs the
 *                      extractor, and shows a small box with a Copy button.
 *
 * Rules for editing them: plain ES2015, a semicolon after every statement, and no
 * comments inside the text (the text is squeezed into one bookmark address).
 * tests/e2e/hub-amazon-import.spec.ts runs both against three saved page layouts.
 */

export const EXTRACTOR_SOURCE = String.raw`function (doc, href) {
  var IMAGE_HOST = /(^|\.)(m\.media-amazon\.com|images-na\.ssl-images-amazon\.com|images-amazon\.com)$/i;
  var PRODUCT = /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Za-z0-9]{10})(?=[\/?#]|$)/;
  var NOT_THE_LIST = /carousel|sims|recommend|sponsored|p13n|(^|[\s_-])rhf/i;
  var NOT_A_PHOTO = /sprite|pixel|transparent|spinner|loading|\.gif$|\.svg$/i;
  var NOT_A_NAME = /^(add to|see |view |buy |shop |quick look|learn more|details|remove|delete|move|compare|click|image|photo)|[$€£]\s?\d/i;

  function clean(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }
  function codeOf(a) {
    var m = PRODUCT.exec(a.getAttribute("href") || "");
    return m ? m[1].toUpperCase() : null;
  }
  function outsideTheList(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var cls = typeof n.className === "string" ? n.className : n.getAttribute("class") || "";
      if (NOT_THE_LIST.test((n.id || "") + " " + cls)) return true;
    }
    return false;
  }
  function pictureOf(img) {
    var tries = [img.getAttribute("src"), img.getAttribute("data-src"), img.getAttribute("data-lazy-src"), img.getAttribute("data-a-hires")];
    for (var i = 0; i < tries.length; i++) {
      if (!tries[i]) continue;
      var u;
      try {
        u = new URL(tries[i], href);
      } catch (e) {
        continue;
      }
      if (!/^https?:$/.test(u.protocol) || !IMAGE_HOST.test(u.hostname) || NOT_A_PHOTO.test(u.pathname)) continue;
      var sized = /^(\/images\/I\/[A-Za-z0-9+%-]+)(\.[^\/]*)?\.(jpe?g|png|webp)$/i.exec(u.pathname);
      return "https://" + u.hostname + (sized ? sized[1] + "._SL300_." + sized[3] : u.pathname);
    }
    return null;
  }
  function addName(found, s) {
    s = clean(s);
    if (s.length < 4 || s.length > 300 || !/[A-Za-z\u00C0-\uFFFF]/.test(s) || NOT_A_NAME.test(s)) return;
    if (s.length > found.name.length) found.name = s;
  }
  function onlyThisProduct(box, code) {
    var links = box.querySelectorAll("a[href]");
    for (var i = 0; i < links.length; i++) {
      var other = codeOf(links[i]);
      if (other && other !== code) return false;
    }
    return true;
  }

  var order = [];
  var byCode = {};
  var links = doc.querySelectorAll("a[href]");
  for (var i = 0; i < links.length; i++) {
    var a = links[i];
    var code = codeOf(a);
    if (!code) continue;
    var found = byCode[code];
    if (!found) {
      found = byCode[code] = { asin: code, name: "", image: null, inList: false };
      order.push(found);
    }
    if (!outsideTheList(a)) found.inList = true;
    addName(found, a.getAttribute("title"));
    addName(found, a.textContent);

    var box = a;
    var up = a;
    for (var level = 0; level < 6 && up; level++) {
      if (!onlyThisProduct(up, code)) break;
      box = up;
      up = up.parentElement;
      if (up === doc.body || up === doc.documentElement) break;
    }
    var imgs = box.querySelectorAll("img");
    for (var k = 0; k < imgs.length; k++) {
      var pic = pictureOf(imgs[k]);
      if (pic && !found.image) found.image = pic;
      if (pic || a.contains(imgs[k])) addName(found, imgs[k].getAttribute("alt"));
    }
  }

  var inList = order.filter(function (f) {
    return f.inList;
  });
  var kept = inList.length ? inList : order;
  var page = href;
  try {
    var here = new URL(href);
    page = here.origin + here.pathname;
  } catch (e) {}
  return {
    v: 1,
    source: page,
    title: clean(doc.title).slice(0, 200),
    items: kept.map(function (f) {
      return { asin: f.asin, name: f.name, url: "https://www.amazon.com/dp/" + f.asin, image: f.image };
    })
  };
}`;

/** How long the helper keeps scrolling before it gives up waiting for more products, in milliseconds. */
export const SCROLL_CAP_MS = 25_000;

export const RUNNER_SOURCE = String.raw`function () {
  var d = document;
  var ID = "txm-copy-amazon-list";
  var old = d.getElementById(ID);
  if (old) old.remove();
  var extract = __EXTRACTOR__;

  function el(tag, css, text) {
    var n = d.createElement(tag);
    n.style.cssText = css;
    if (text) n.textContent = text;
    return n;
  }
  var FONT = "font:16px/1.45 system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#111;";
  var BUTTON = FONT + "min-height:44px;padding:0 18px;border-radius:22px;cursor:pointer;font-weight:600;";
  var box = el("div", FONT + "position:fixed;z-index:2147483647;top:16px;right:16px;width:340px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:16px;background:#fff;border:2px solid #111;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.3);text-align:left;");
  box.id = ID;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Copy my Amazon list");
  var msg = el("p", FONT + "margin:0 0 12px;font-weight:600;", "Reading your list. Scrolling to the end for you…");
  msg.setAttribute("role", "status");
  var area = el("textarea", FONT + "display:none;width:100%;height:96px;box-sizing:border-box;margin:0 0 12px;padding:8px;border:1px solid #767676;border-radius:8px;font-size:13px;background:#fff;resize:vertical;");
  area.readOnly = true;
  area.setAttribute("aria-label", "Your list, ready to copy");
  var row = el("div", "display:flex;gap:8px;flex-wrap:wrap;");
  var copy = el("button", BUTTON + "display:none;background:#111;color:#fff;border:2px solid #111;", "Copy");
  var close = el("button", BUTTON + "background:#fff;border:2px solid #111;", "Close");
  copy.type = close.type = "button";
  row.appendChild(copy);
  row.appendChild(close);
  box.appendChild(msg);
  box.appendChild(area);
  box.appendChild(row);
  d.body.appendChild(box);

  var stopped = false;
  close.onclick = function () {
    stopped = true;
    box.remove();
  };

  function finish() {
    if (stopped) return;
    var data = extract(d, location.href);
    var n = data.items.length;
    var what = n + (n === 1 ? " product" : " products");
    if (!n) {
      msg.textContent = "No products found on this page. Open your Amazon list, then press the helper again.";
      return;
    }
    var json = JSON.stringify(data);
    area.value = json;
    area.style.display = "block";
    copy.style.display = "inline-block";
    msg.textContent = "Found " + what + ". Press Copy, then go back to the Hub and paste.";
    function copied() {
      msg.textContent = "Copied " + what + ". Go back to the Hub and paste.";
      copy.textContent = "Copy again";
    }
    function byHand() {
      area.focus();
      area.select();
      var ok = false;
      try {
        ok = d.execCommand("copy");
      } catch (e) {}
      if (ok) copied();
      else msg.textContent = "Could not copy for you. The text below is selected: press Ctrl+C (Cmd+C on a Mac), then paste it in the Hub.";
    }
    copy.onclick = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(json).then(copied, byHand);
      else byHand();
    };
    copy.focus();
  }

  var started = Date.now();
  var last = -1;
  var same = 0;
  (function step() {
    if (stopped) return;
    var n = extract(d, location.href).items.length;
    same = n === last ? same + 1 : 0;
    last = n;
    if (same >= 3 || Date.now() - started > __CAP__) {
      window.scrollTo(0, 0);
      finish();
      return;
    }
    msg.textContent = "Reading your list. Scrolling to the end for you… " + n + " so far.";
    window.scrollTo(0, Math.max(d.body.scrollHeight, d.documentElement.scrollHeight));
    setTimeout(step, 800);
  })();
}`;

/** The helper as one function expression, for the tests and for the bookmark. */
export function bookmarkletCode(capMs: number = SCROLL_CAP_MS): string {
  return RUNNER_SOURCE.replace("__EXTRACTOR__", () => EXTRACTOR_SOURCE).replace("__CAP__", String(capMs));
}

/** The address a staff member drags to the bookmarks bar. */
export function buildBookmarklet(): string {
  const squeezed = bookmarkletCode()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
  return `javascript:${encodeURIComponent(`void (${squeezed})();`)}`;
}
