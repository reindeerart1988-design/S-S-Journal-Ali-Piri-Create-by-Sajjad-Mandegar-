/* S&S Journal — interface language (fa / en).
   The checklist, Market Monitor and roadmap texts stay Persian in both languages (user's choice);
   everything around them switches. The choice is kept on this device only (localStorage 'ssj.lang').
   - static page texts : STATIC below, exact Persian text -> English
   - texts made in app.js : L('fa', 'en')
   - checklist scenario names shown outside the checklist : term() */
(function (global) {
  'use strict';
  const STATIC = {
    /* sign-in */
    'در حال بررسی…': 'Checking…', 'ورود': 'Sign in', 'ثبت‌نام': 'Sign up', 'نام': 'Name', 'ایمیل': 'Email', 'رمز عبور': 'Password',
    'رمز عبور را فراموش کرده‌ام': 'I forgot my password', 'رمز عبور جدیدت را وارد کن.': 'Enter your new password.', 'رمز عبور جدید': 'New password', 'ذخیره رمز جدید': 'Save new password',
    'حساب شما هنوز فعال نشده است. هزینهٔ اشتراک ماهانهٔ این ژورنال ۴۰۰ هزار تومان است. در صورت تمایل به استفاده، برای فعال‌سازی اشتراک به آیدی': 'Your account is not active yet. This journal costs 400,000 Toman per month. To activate your subscription, message',
    'در تلگرام پیام دهید.': 'on Telegram.', 'خروج': 'Sign out', 'تهیه اشتراک': 'Get a subscription',
    /* navigation */
    'حساب فعال': 'Active account', '+ ثبت معامله': '+ New trade', 'معامله': 'Trade', 'داشبورد': 'Dashboard', 'چک‌لیست ورود': 'Entry Checklist', 'مارکت مانیتور': 'Market Monitor',
    'مرور': 'Review', 'ژورنال': 'Journal', 'تقویم': 'Calendar', 'گزارش‌ها و تحلیل': 'Reports', 'بیشتر': 'More', 'حساب‌ها': 'Accounts', 'رودمپ': 'Roadmap', 'مدیریت کاربران': 'Users', 'تنظیمات': 'Settings', 'چک‌لیست': 'Checklist',
    /* dashboard */
    'خلاصه عملکرد': 'Performance summary', '۷ روز': '7 days', '۳۰ روز': '30 days', '۹۰ روز': '90 days', 'همه': 'All', 'منحنی سرمایه': 'Equity curve', 'معاملات اخیر': 'Recent trades', 'بر اساس سناریو': 'By scenario',
    'ساعت ورود و نتیجه': 'Entry time and result', 'سود، بالای خط': 'Win, above the line', 'ضرر، پایین خط': 'Loss, below the line', 'سر به سر، روی خط': 'Break-even, on the line',
    /* views */
    'شروع دوباره': 'Start over', 'با هر رویداد بازار و تغییر لگ دوباره مرور کن': 'Go through it again after every market event or new leg', 'مرور از اول': 'Reset',
    'ژورنال معاملات': 'Trade Journal', 'سود': 'Win', 'ضرر': 'Loss', 'سر به سر': 'Break-even', 'سود و زیان روزانه · وقت نیویورک': 'Daily P&L · New York time', 'ماه قبل': 'Previous', 'ماه بعد': 'Next',
    'حساب‌های معاملاتی': 'Trading Accounts', 'موجودی، کمیسیون و قوانین حساب (اختیاری)': 'Balance, commission and account rules (optional)', '+ حساب جدید': '+ New account',
    'رودمپ استراتژی': 'Strategy Roadmap', 'قوانین، فیلترهای قبل از ورود و نمونه ورودها': 'Rules, pre-entry filters and sample entries',
    /* admin */
    'اشتراک فعال': 'Active', 'منقضی': 'Expired', 'در انتظار تأیید': 'Awaiting approval', 'معلق': 'Suspended', 'جستجوی ایمیل': 'Search email', 'بارگذاری دوباره': 'Refresh',
    /* settings */
    'پروفایل، پشتیبان‌گیری و داده‌ها': 'Profile, backup and data', 'پروفایل': 'Profile', 'نام نمایشی': 'Display name', 'ذخیره': 'Save', 'ظاهر': 'Appearance', '🌙 تیره': '🌙 Dark', '☀️ روشن': '☀️ Light', 'زبان': 'Language',
    'حساب کاربری': 'Your account', 'خروج از حساب': 'Sign out', 'پشتیبان‌گیری': 'Backup', 'همه داده‌ها خودکار روی سرور ذخیره می‌شوند. برای یک نسخه پشتیبان شخصی، از خروجی JSON استفاده کن.': 'Everything is saved to the server automatically. For a personal backup copy, export a JSON file.', 'خروجی JSON': 'Export JSON', 'ورود JSON': 'Import JSON',
    /* trade form */
    'ثبت معامله': 'New trade', 'تاریخ': 'Date', 'ساعت ورود (NY)': 'Entry time (NY)', 'جهت': 'Direction', 'نتیجه': 'Result', 'سر به سر / فری': 'Break-even', 'مثلاً 2 یا -1': 'e.g. 2 or -1', 'سود / زیان ($)': 'P&L ($)', 'نوع ورود': 'Entry', 'ورود اول': 'First entry', 'ورود دوم': 'Second entry',
    'دلیل ورود': 'Reason for entry', 'سناریو، POI و تأیید ورود را کوتاه بنویس': 'Scenario, POI and entry confirmation, in short', 'لینک تصویر ۱۵ دقیقه': '15m chart link', 'لینک تصویر ۱ دقیقه': '1m chart link', 'یادداشت': 'Notes', 'نکات تکنیکال یا هر مطلبی که می‌خواهی کنار این معامله بماند': 'Anything you want to keep with this trade', 'حذف': 'Delete', 'انصراف': 'Cancel',
    /* account form */
    'حساب جدید': 'New account', 'نام حساب': 'Account name', 'شرکت پراپ': 'Prop firm', 'اختیاری': 'Optional', 'مرحله حساب': 'Stage', 'چالش': 'Evaluation', 'فاندد': 'Funded', 'شخصی': 'Personal', 'موجودی اولیه ($)': 'Starting balance ($)', 'کمیسیون هر معامله ($)': 'Commission per trade ($)', 'قوانین حساب': 'Account rules', '(اختیاری · خالی بگذاری یعنی ندارد)': '(optional · leave empty for none)',
    'هدف سود (٪)': 'Profit target (%)', 'حداکثر افت روزانه (٪)': 'Max daily loss (%)', 'حداکثر افت کلی (٪)': 'Max total loss (%)', 'حداقل روز معاملاتی': 'Min trading days', 'حذف حساب': 'Delete account',
    /* subscription */
    'اشتراک ماهانه': 'Monthly subscription', '۴۰۰,۰۰۰ تومان': '400,000 Toman', 'برای تهیه یا تمدید اشتراک، در تلگرام به': 'To subscribe or renew, message', 'پیام بدهید.': 'on Telegram.', 'پیام در تلگرام': 'Message on Telegram', 'بستن': 'Close',
    'پیش‌نمایش · داده‌ها نمونه‌اند': 'Preview · sample data'
  };
  /* Checklist names used in trades and reports. */
  const TERMS = {
    'داخل پری‌مارکت': 'Inside pre-market', 'سقف پری‌مارکت': 'Pre-market high', 'کف پری‌مارکت': 'Pre-market low', 'خارج پری‌مارکت': 'Outside pre-market', 'سوئینگ دلیوری BSL': 'Delivery swing BSL', 'سوئینگ دلیوری SSL': 'Delivery swing SSL', 'سوئینگ دلیوری': 'Delivery swing',
    'BSL اکسترنال': 'External BSL', 'SSL اکسترنال': 'External SSL', 'چاپ‌چاپ': 'Choppy', 'روند / شیفت ۱۵': 'Trend / 15m shift',
    'دلیوری FVG': 'FVG delivery', 'دلیوری Order Block': 'Order Block delivery', 'دلیوری Breaker': 'Breaker delivery',
    'سوئیپ': 'Sweep', 'سوئیپ با شدو': 'Wick sweep', 'سوئیپ CRT': 'CRT sweep', 'سوئیپ BOX': 'BOX sweep', 'سوئیپ SMT': 'SMT sweep', 'گرفتن با F': 'Taken with FVG', 'CRT/BOX بعد از شدو': 'CRT/BOX after the wick',
    'عبور بیش از ۱۰۰ پیپ با کلوز بدنه': '100+ pips with a body close', 'شکست با F': 'Break with FVG', 'در جهت روند': 'With the trend', 'SMT تا بلاک': 'SMT to the block',
    'ریفاین FVG': 'FVG refine', 'ریفاین بلاک کوچک‌تر': 'Smaller block refine',
    'F در NQ و ES سالم است': 'FVG valid on NQ and ES', 'F در NQ تبدیل به IF شد': 'NQ FVG inverted', 'F در ES تبدیل به IF شد': 'ES FVG inverted', 'F در ES وجود ندارد': 'No FVG on ES',
    'بلاک معتبر NQ در همان جهت': 'valid NQ block, same direction', 'BPR خلاف جهت': 'opposite BPR', 'FVG خلاف جهت': 'opposite FVG', 'FVG دیگر در NQ': 'another NQ FVG', 'بلاک معتبر در NQ': 'valid NQ block',
    'MSS اصلی': 'Main MSS', 'MSS اینترنال': 'Internal MSS', 'چک‌لیست ژورنال قبلی': 'Old journal checklist', 'چک‌لیست قدیمی': 'Old checklist',
    'مدل ۱ | CRT / BOX': 'Model 1 | CRT / BOX', 'مدل ۲ | iFVG + CISD / MSS': 'Model 2 | iFVG + CISD / MSS', 'مدل ۳ | MSS + FVG': 'Model 3 | MSS + FVG',
    'چک‌لیست استراتژی (قدیمی)': 'Strategy checklist (old)', 'Pre-Market Swing Model (قدیمی)': 'Pre-Market Swing Model (old)', 'Pre-Market Swing + POI (نسخه قبلی)': 'Pre-Market Swing + POI (previous version)', 'چک‌لیست ورود iFVG / CISD / MSS (قدیمی)': 'iFVG / CISD / MSS checklist (old)', 'CRT / BOX (قدیمی)': 'CRT / BOX (old)'
  };
  const BACK = {};
  Object.entries(STATIC).forEach(([fa, en]) => { if (!(en in BACK)) BACK[en] = fa; });

  let lang = 'fa';
  try { if (localStorage.getItem('ssj.lang') === 'en') lang = 'en'; } catch (e) {}
  const L = (fa, en) => (lang === 'en' ? en : fa);
  const term = s => (lang === 'en' ? String(s).split(' · ').map(p => p.split(' → ').map(x => TERMS[x] || x).join(' → ')).join(' · ') : s);

  /* Parts that stay Persian keep their own direction. */
  const FA = '#liveModels,#liveChecklist,#liveVerdict,.mini-monitor,#monitor,#formModels,#formChecklist,#v-roadmap>*:not(.head)';
  function apply(root = document) {
    const h = document.documentElement; h.lang = lang; h.dir = lang === 'en' ? 'ltr' : 'rtl';
    root.querySelectorAll(FA).forEach(el => { el.lang = 'fa'; el.dir = 'rtl'; el.dataset.fa = ''; });
    const conv = raw => {
      const t = raw.trim(), fa = STATIC[t] ? t : BACK[t];
      return fa ? raw.replace(t, () => (lang === 'en' ? STATIC[fa] : fa)) : null;
    };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('[data-fa],script,style,[data-lang-pick],.brand') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n; (n = w.nextNode());) { const c = conv(n.data); if (c != null && c !== n.data) n.data = c; }
    document.querySelectorAll('[placeholder],[aria-label]').forEach(el => {
      if (el.closest('[data-fa]')) return;
      ['placeholder', 'aria-label'].forEach(a => { const v = el.getAttribute(a), c = v && conv(v); if (c) el.setAttribute(a, c); });
    });
    document.querySelectorAll('#tradeForm textarea').forEach(t => { t.dir = lang === 'en' ? 'auto' : ''; });
    document.querySelectorAll('[data-lang-pick]').forEach(b => { const on = b.dataset.langPick === lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  function set(l) {
    if (l === lang || (l !== 'fa' && l !== 'en')) return false;
    lang = l; try { localStorage.setItem('ssj.lang', l); } catch (e) {}
    apply(); return true;
  }
  global.SSLang = { L, term, set, apply, get lang() { return lang; } };
  apply();
})(window);
