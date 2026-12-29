(function () {
  const doc = document;

  /* ═══════ UTILITIES ═══════ */
  function qs(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function qsa(sel, ctx) { return (ctx || doc).querySelectorAll(sel); }

  function toast(msg) {
    const existing = qs('.toast-notification');
    if (existing) existing.remove();
    const el = doc.createElement('div');
    el.className = 'toast-notification';
    el.textContent = msg;
    doc.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function renderMarkdown(text) {
    let html = text
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/^######\s+(.+)$/gm, '<h6>$1</h6>')
      .replace(/^#####\s+(.+)$/gm, '<h5>$1</h5>')
      .replace(/^####\s+(.+)$/gm, '<h4>$1</h4>')
      .replace(/^###\s+(.+)$/gm, '<h3>$1</h3>')
      .replace(/^##\s+(.+)$/gm, '<h2>$1</h2>')
      .replace(/^#\s+(.+)$/gm, '<h1>$1</h1>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/^[-*]\s+(.+)$/gm, '<li>$1</li>')
      .replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');
    html = html.replace(/((?:<li>.*?<\/li><br>?)+)/g, (match) => {
      return '<ul>' + match.replace(/<br>/g, '') + '</ul>';
    });
    return '<p>' + html + '</p>';
  }

  /* ═══════ CONFIG ═══════ */
  const API_BASE = window.resolveAgriShieldApiOrigin?.() || null;
  const PREDICT_URL = API_BASE ? API_BASE + '/predict' : null;
  const AI_ORIGIN = window.resolveAgriShieldAiOrigin?.() || null;
  const AI_BASE = window.resolveAgriShieldAiBase?.() || null;
  const MAX_FILE_SIZE = 10 * 1024 * 1024;

  const LANGUAGE_CONFIG = {
    en: { label: 'English', locale: 'en-US' },
    hi: { label: 'Hindi', locale: 'hi-IN' },
    te: { label: 'Telugu', locale: 'te-IN' },
    ta: { label: 'Tamil', locale: 'ta-IN' },
    kn: { label: 'Kannada', locale: 'kn-IN' },
    ml: { label: 'Malayalam', locale: 'ml-IN' },
    mr: { label: 'Marathi', locale: 'mr-IN' },
    gu: { label: 'Gujarati', locale: 'gu-IN' },
    pa: { label: 'Punjabi', locale: 'pa-IN' },
    bn: { label: 'Bengali', locale: 'bn-IN' },
    or: { label: 'Odia', locale: 'or-IN' },
    ur: { label: 'Urdu', locale: 'ur-PK' },
    es: { label: 'Spanish', locale: 'es-ES' },
    fr: { label: 'French', locale: 'fr-FR' },
    de: { label: 'German', locale: 'de-DE' },
    ja: { label: 'Japanese', locale: 'ja-JP' },
    zh: { label: 'Chinese', locale: 'zh-CN' },
    ar: { label: 'Arabic', locale: 'ar-SA' }
  };

  const TRANSLATIONS = (window.AGRI_TRANSLATIONS) || {};

  const LANGUAGE_VOICE_MAP = {
    English: 'en',
    Hindi: 'hi',
    Telugu: 'te',
    Tamil: 'ta',
    Kannada: 'kn',
    Malayalam: 'ml',
    Marathi: 'mr',
    Gujarati: 'gu',
    Punjabi: 'pa',
    Bengali: 'bn',
    Odia: 'or',
    Urdu: 'ur',
    Spanish: 'es',
    French: 'fr',
    German: 'de',
    Japanese: 'ja',
    Chinese: 'zh',
    Arabic: 'ar'
  };

  function prepareTextForSpeech(text) {
    if (!text) return '';
    let clean = String(text)
      // Strip markdown formatting
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/#{1,6}\s/g, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Bullets / numbering
      .replace(/^\s*[-*+]\s/gm, '')
      .replace(/^\s*\d+\.\s/gm, '')
      // Newlines & extra spaces
      .replace(/\n{2,}/g, '. ')
      .replace(/\n/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (!clean) return '';

    // Limit to ~500 chars and cut at sentence boundary when possible
    if (clean.length > 500) {
      const cutAt = clean.lastIndexOf('.', 500);
      clean = cutAt > 200 ? clean.substring(0, cutAt + 1) : clean.substring(0, 500);
    }

    return clean;
  }

  // Voice output is opt-in for this exact configured AI origin. Do not read
  // browser-stored provider keys or silently switch speech providers.
  const VOICE_CONSENT_KEY = 'agrishield_voice_origin_v1';
  let voiceRequest = null, voiceAudio = null, voiceAudioUrl = null, voiceGeneration = 0;

  function stopVoiceOutput() {
    voiceGeneration++;
    if (voiceRequest) voiceRequest.abort();
    voiceRequest = null;
    if (voiceAudio) { voiceAudio.pause(); voiceAudio = null; }
    if (voiceAudioUrl) { URL.revokeObjectURL(voiceAudioUrl); voiceAudioUrl = null; }
  }

  async function speakAI(text, language) {
    if (!text || !voiceEnabled || !AI_BASE) return false;
    const prepared = prepareTextForSpeech(text);
    if (!prepared) return false;
    const langCode = LANGUAGE_VOICE_MAP[language] || 'en';
    stopVoiceOutput();
    const generation = voiceGeneration;
    const controller = new AbortController();
    voiceRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(AI_BASE + '/speak', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: prepared, language: langCode }),
        credentials: 'omit', cache: 'no-store', redirect: 'error',
        signal: controller.signal
      });
      if (!voiceEnabled || generation !== voiceGeneration) return false;
      if (!response.ok || !/^audio\//i.test(response.headers.get('Content-Type') || '')) throw new Error('Voice unavailable');
      const blob = await response.blob();
      if (!voiceEnabled || generation !== voiceGeneration) return false;
      if (!blob.size || blob.size > 2 * 1024 * 1024) throw new Error('Invalid voice response');
      const url = URL.createObjectURL(blob);
      voiceAudioUrl = url;
      const audio = new Audio(url);
      voiceAudio = audio;
      const cleanup = () => {
        if (voiceAudio === audio) stopVoiceOutput();
      };
      audio.addEventListener('ended', cleanup, { once: true });
      audio.addEventListener('error', cleanup, { once: true });
      await audio.play();
      if (!voiceEnabled || generation !== voiceGeneration) return false;
      return true;
    } catch {
      if (voiceEnabled && generation === voiceGeneration) {
        stopVoiceOutput();
        toast('Voice output unavailable from the configured AI service.');
      }
      return false;
    } finally {
      clearTimeout(timeout);
      if (voiceRequest === controller) voiceRequest = null;
    }
  }

  /* ═══════ STATE ═══════ */
  let selectedFile = null;
  let isAnalyzing = false;
  let lastPrediction = null;
  let lastAdvisory = null;
  let voiceEnabled = false;
  let currentLang = 'en';
  let detectionSource = 'ml'; // 'ml' or 'gemini-vision'

  try {
    currentLang = localStorage.getItem('lang') || localStorage.getItem('agrishield_lang') || 'en';
    // A legacy unmuted preference alone never authorizes remote speech.
    voiceEnabled = Boolean(AI_ORIGIN && localStorage.getItem(VOICE_CONSENT_KEY) === AI_ORIGIN
      && localStorage.getItem('agrishield_voice_muted') !== 'true');
  } catch {
    currentLang = 'en';
    voiceEnabled = false;
  }


  /* ═══════ PLANT KNOWLEDGE DATABASE ═══════ */
  const PLANT_KNOWLEDGE = {
    'Tomato': {
      sciName: 'Solanum lycopersicum', common: 'Tomato, Love Apple', genus: 'Solanum', family: 'Solanaceae', order: 'Solanales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun (6-8h)', soil: 'Loamy, Well-drained', ph: '6.0 - 6.8', temp: '18-30°C', water: 'Every 1-2 Days', repot: 'Every 1-2 Years',
      pests: ['Aphids', 'Whiteflies', 'Hornworms', 'Spider mites'], diseases: ['Late blight', 'Early blight', 'Leaf curl', 'Septoria leaf spot', 'Bacterial spot'],
      uses: 'Tomatoes are widely used in salads, sauces, soups, and cooking worldwide. They are rich in lycopene, vitamins A and C, and antioxidants.', culture: 'Tomatoes symbolize abundance and are a staple in Mediterranean, Mexican, and Indian cuisines. They were once considered ornamental before becoming a food crop.', similar: ['Pepper', 'Eggplant', 'Potato']
    },
    'Pepper': {
      sciName: 'Capsicum annuum', common: 'Bell Pepper, Sweet Pepper', genus: 'Capsicum', family: 'Solanaceae', order: 'Solanales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun (6-8h)', soil: 'Sandy Loam', ph: '6.0 - 6.8', temp: '20-30°C', water: 'Every 2-3 Days', repot: 'Annually',
      pests: ['Aphids', 'Pepper weevils', 'Thrips'], diseases: ['Bacterial spot', 'Anthracnose', 'Phytophthora blight'],
      uses: 'Bell peppers are consumed raw in salads, stuffed, stir-fried, and used as seasoning. They are rich in vitamin C and beta-carotene.', culture: 'Peppers are native to the Americas and have become central to cuisines worldwide, from Hungarian paprika to Asian chili dishes.', similar: ['Tomato', 'Eggplant', 'Chili']
    },
    'Potato': {
      sciName: 'Solanum tuberosum', common: 'Potato, Spud', genus: 'Solanum', family: 'Solanaceae', order: 'Solanales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Loamy, Sandy', ph: '5.5 - 6.5', temp: '15-25°C', water: 'Every 2-3 Days', repot: 'N/A (tuber crop)',
      pests: ['Colorado potato beetle', 'Aphids', 'Wireworms'], diseases: ['Late blight', 'Early blight', 'Scab', 'Black leg'],
      uses: 'Potatoes are one of the most important food crops globally, used in countless dishes from fries to curries. High in carbohydrates, vitamin C, and potassium.', culture: 'Originating from the Andes, potatoes became a staple food in Europe and have shaped agricultural history, including the Irish Potato Famine.', similar: ['Sweet Potato', 'Tomato', 'Eggplant']
    },
    'Corn': {
      sciName: 'Zea mays', common: 'Corn, Maize', genus: 'Zea', family: 'Poaceae', order: 'Poales', plantClass: 'Liliopsida, Monocotyledons',
      sunlight: 'Full Sun (8h+)', soil: 'Rich, Well-drained', ph: '5.8 - 7.0', temp: '21-30°C', water: 'Regular watering', repot: 'N/A (field crop)',
      pests: ['Corn earworm', 'European corn borer', 'Armyworm'], diseases: ['Gray leaf spot', 'Common rust', 'Northern leaf blight', 'Cercospora leaf spot'],
      uses: 'Corn is a major cereal crop used for food, animal feed, ethanol production, and industrial products. Rich in fiber and essential nutrients.', culture: 'Corn was domesticated by indigenous peoples of Mexico over 10,000 years ago and is central to many Native American cultures and traditions.', similar: ['Sorghum', 'Wheat', 'Rice']
    },
    'Apple': {
      sciName: 'Malus domestica', common: 'Apple', genus: 'Malus', family: 'Rosaceae', order: 'Rosales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Loamy, Well-drained', ph: '6.0 - 7.0', temp: '15-25°C', water: 'Every 3-5 Days', repot: 'Every 2-3 Years',
      pests: ['Codling moth', 'Apple maggot', 'Aphids'], diseases: ['Apple scab', 'Cedar apple rust', 'Black rot', 'Fire blight'],
      uses: 'Apples are consumed fresh, juiced, cooked in pies and sauces. They are rich in fiber, vitamin C, and antioxidants.', culture: 'Apples symbolize knowledge, health, and temptation across cultures. The proverb "An apple a day keeps the doctor away" reflects their perceived health benefits.', similar: ['Pear', 'Cherry', 'Peach']
    },
    'Grape': {
      sciName: 'Vitis vinifera', common: 'Grape, Grapevine', genus: 'Vitis', family: 'Vitaceae', order: 'Vitales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Sandy Loam', ph: '5.5 - 7.0', temp: '15-30°C', water: 'Weekly, deep', repot: 'N/A (vine)',
      pests: ['Japanese beetles', 'Grape berry moth', 'Phylloxera'], diseases: ['Esca (Black measles)', 'Leaf blight', 'Black rot'],
      uses: 'Grapes are eaten fresh, dried as raisins, and fermented into wine. They contain resveratrol and powerful antioxidants.', culture: 'Grapes have been cultivated for thousands of years and are central to winemaking traditions across the Mediterranean.', similar: ['Blueberry', 'Raspberry', 'Currant']
    },
    'Strawberry': {
      sciName: 'Fragaria × ananassa', common: 'Strawberry', genus: 'Fragaria', family: 'Rosaceae', order: 'Rosales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Sandy Loam', ph: '5.5 - 6.5', temp: '15-25°C', water: 'Every 1-2 Days', repot: 'Annually',
      pests: ['Slugs', 'Spider mites', 'Aphids'], diseases: ['Gray mold', 'Leaf scorch', 'Powdery mildew'],
      uses: 'Strawberries are enjoyed fresh, in desserts, jams, and smoothies. They are rich in vitamin C, manganese, and antioxidants.', culture: 'Strawberries symbolize spring, love, and fertility. They have been cultivated since the Roman era.', similar: ['Raspberry', 'Blueberry', 'Blackberry']
    },
    'Peach': {
      sciName: 'Prunus persica', common: 'Peach', genus: 'Prunus', family: 'Rosaceae', order: 'Rosales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Sandy Loam, Well-drained', ph: '6.0 - 7.0', temp: '18-28°C', water: 'Every 3-4 Days', repot: 'Every 2-3 Years',
      pests: ['Peach tree borer', 'Aphids', 'Oriental fruit moth'], diseases: ['Bacterial spot', 'Brown rot', 'Peach leaf curl'],
      uses: 'Peaches are eaten fresh, canned, dried, and used in pies and preserves. They are rich in vitamins A and C.', culture: 'In Chinese culture, peaches symbolize longevity and immortality. They are one of the oldest cultivated fruits.', similar: ['Nectarine', 'Plum', 'Cherry']
    },
    'Cherry': {
      sciName: 'Prunus avium', common: 'Cherry', genus: 'Prunus', family: 'Rosaceae', order: 'Rosales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Loamy, Well-drained', ph: '6.0 - 7.5', temp: '15-25°C', water: 'Every 3-5 Days', repot: 'Every 2-3 Years',
      pests: ['Cherry fruit fly', 'Aphids', 'Spider mites'], diseases: ['Powdery mildew', 'Brown rot', 'Leaf spot'],
      uses: 'Cherries are consumed fresh, dried, in baking, and juiced. They contain melatonin and antioxidants for anti-inflammatory benefits.', culture: 'Cherry blossoms (Sakura) hold deep cultural significance in Japan, symbolizing the beauty and transience of life.', similar: ['Plum', 'Peach', 'Apricot']
    },
    'Soybean': {
      sciName: 'Glycine max', common: 'Soybean, Soya bean', genus: 'Glycine', family: 'Fabaceae', order: 'Fabales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Loamy', ph: '6.0 - 7.0', temp: '20-30°C', water: 'Regular, moderate', repot: 'N/A (field crop)',
      pests: ['Soybean aphid', 'Bean leaf beetle', 'Stink bugs'], diseases: ['Soybean rust', 'Frogeye leaf spot', 'Sudden death syndrome'],
      uses: 'Soybeans are used to make tofu, soy milk, soy sauce, tempeh, and animal feed. One of the richest plant sources of protein.', culture: 'Soybeans have been cultivated in East Asia for over 5,000 years and are central to vegetarian diets globally.', similar: ['Peanut', 'Lentil', 'Chickpea']
    },
    'Squash': {
      sciName: 'Cucurbita spp.', common: 'Squash, Pumpkin', genus: 'Cucurbita', family: 'Cucurbitaceae', order: 'Cucurbitales', plantClass: 'Magnoliopsida, Dicotyledons',
      sunlight: 'Full Sun', soil: 'Rich, Well-drained', ph: '6.0 - 6.8', temp: '18-30°C', water: 'Every 2-3 Days', repot: 'N/A (vine crop)',
      pests: ['Squash bugs', 'Vine borers', 'Cucumber beetles'], diseases: ['Powdery mildew', 'Downy mildew', 'Bacterial wilt'],
      uses: 'Squash varieties are eaten roasted, in soups, and as decorative gourds. Rich in fiber, vitamins A and C.', culture: 'Squash is one of the "Three Sisters" crops alongside corn and beans in Native American agriculture.', similar: ['Cucumber', 'Melon', 'Zucchini']
    }
  };

  /* Unmapped crops must never inherit an invented reference profile. */
  const UNKNOWN_PLANT = {
    sciName: 'Not available', common: '—', genus: '—', family: '—', order: '—', plantClass: '—',
    sunlight: 'Not available', soil: 'Not available', ph: 'Not available', temp: 'Not available', water: 'Not available', repot: 'Not available',
    pests: ['No reference available'], diseases: ['No reference available'],
    uses: 'No crop-specific reference available.', culture: 'No crop-specific reference available.', similar: []
  };

  /** Extract base plant name from predicted class like "Tomato___Late_blight" */
  function extractPlantName(predictedClass) {
    // Preserve the crop component of PlantVillage labels, including compound
    // names. Only explicit aliases below can map it to a reference profile.
    const raw = predictedClass.includes('___') ? predictedClass.split('___')[0] : predictedClass.split('_')[0];
    return raw.replace(/_/g, ' ').trim() || 'Unknown crop';
  }

  function getPlantData(predictedClass) {
    const plantName = extractPlantName(predictedClass);
    const normalized = plantName.toLowerCase().replace(/\s+/g, ' ');
    const aliases = { 'corn (maize)': 'Corn', 'pepper, bell': 'Pepper', 'pepper bell': 'Pepper', 'pepper,': 'Pepper', 'cherry (including sour)': 'Cherry' };
    const key = Object.hasOwn(aliases, normalized) ? aliases[normalized] :
      Object.keys(PLANT_KNOWLEDGE).find(name => name.toLowerCase() === normalized);
    if (key && Object.hasOwn(PLANT_KNOWLEDGE, key)) {
      return { ...PLANT_KNOWLEDGE[key], displayName: key, referenceAvailable: true };
    }
    return { ...UNKNOWN_PLANT, displayName: plantName, referenceAvailable: false };
  }

  function isHealthy(predictedClass) {
    return predictedClass.toLowerCase().includes('healthy');
  }

  /* ═══════ NAVBAR + LANGUAGE ═══════ */
  function initNavbar() {
    const navbar = qs('.navbar');
    if (!navbar) return;
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(() => { navbar.classList.toggle('scrolled', window.scrollY > 20); ticking = false; });
        ticking = true;
      }
    });
    const hamburger = doc.getElementById('navHamburger');
    const menu = doc.getElementById('navMenu');
    if (hamburger && menu) {
      hamburger.addEventListener('click', () => menu.classList.toggle('open'));
      qsa('.nav-link', menu).forEach(link => { link.addEventListener('click', () => menu.classList.remove('open')); });
    }
  }

  /* ═══════ SIDEBAR EXPAND/COLLAPSE ═══════ */
  function initSidebar() {
    const appShell = qs('.app-shell');
    const sidebar = doc.getElementById('sidebar');
    const expandBtn = doc.getElementById('sidebarExpandBtn');
    const toggleBtn = doc.getElementById('sidebarToggle');
    if (!appShell || !sidebar) return;

    // Restore expand state from localStorage
    let savedExpanded;
    try { savedExpanded = localStorage.getItem('sidebar_expanded'); } catch { }
    if (savedExpanded === 'true') {
      appShell.classList.add('sidebar-expanded');
    }

    // Desktop expand/collapse
    if (expandBtn) {
      expandBtn.addEventListener('click', () => {
        appShell.classList.toggle('sidebar-expanded');
        const isExpanded = appShell.classList.contains('sidebar-expanded');
        expandBtn.textContent = isExpanded ? '✕' : '☰';
        expandBtn.title = isExpanded ? 'Collapse sidebar' : 'Expand sidebar';
        expandBtn.setAttribute('aria-label', expandBtn.title);
        expandBtn.setAttribute('aria-expanded', String(isExpanded));
        try { localStorage.setItem('sidebar_expanded', String(isExpanded)); } catch { }
      });
      if (appShell.classList.contains('sidebar-expanded')) {
        expandBtn.textContent = '✕';
        expandBtn.title = 'Collapse sidebar';
        expandBtn.setAttribute('aria-label', expandBtn.title);
        expandBtn.setAttribute('aria-expanded', 'true');
      }
    }

    // Mobile drawer: external opener remains reachable with the sidebar closed.
    const closeBtn = doc.getElementById('sidebarClose');
    const mobile = window.matchMedia('(max-width: 1024px)');
    function setDrawer(open, restoreFocus = false) {
      const expanded = mobile.matches && open;
      if (restoreFocus && mobile.matches && toggleBtn) toggleBtn.focus();
      sidebar.classList.toggle('is-open', expanded);
      sidebar.inert = mobile.matches && !expanded;
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', String(expanded));
        toggleBtn.setAttribute('aria-label', expanded ? 'Close navigation' : 'Open navigation');
      }
      if (expanded && closeBtn) closeBtn.focus();
    }
    if (toggleBtn) toggleBtn.addEventListener('click', () => {
      const open = !sidebar.classList.contains('is-open');
      setDrawer(open, !open);
    });
    if (closeBtn) closeBtn.addEventListener('click', () => setDrawer(false, true));
    mobile.addEventListener('change', () => setDrawer(false, mobile.matches && sidebar.contains(doc.activeElement)));
    setDrawer(false);

    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) {
        e.preventDefault();
        setDrawer(false, true);
      }
    });
    doc.addEventListener('click', (e) => {
      if (sidebar.classList.contains('is-open') && !sidebar.contains(e.target) && !toggleBtn?.contains(e.target)) {
        setDrawer(false, sidebar.contains(doc.activeElement));
      }
    });

    // ── Page-based navigation ──
    const PAGE_TITLES = {
      dashboard: 'Field Intelligence',
      crop: 'Crop Detection',
      plant: 'Plant Intelligence',
      treatment: 'Treatment & Advisory',
      risk: 'Risk Monitor',
      weather: 'Weather Intelligence',
      insurance: 'Insurance Automation',
      analytics: 'Analytics',
      settings: 'Settings'
    };

    const sidebarLinks = sidebar.querySelectorAll('.sidebar-link[data-page]');
    const pageSections = doc.querySelectorAll('.page-section[data-page]');
    const topbarTitle = qs('.topbar h1');

    function navigateTo(page) {
      // Hide all pages, show target
      pageSections.forEach(s => {
        s.classList.toggle('active', s.dataset.page === page);
      });
      // Update sidebar active state
      sidebarLinks.forEach(l => {
        const current = l.dataset.page === page;
        l.classList.toggle('active', current);
        if (current) l.setAttribute('aria-current', 'page');
        else l.removeAttribute('aria-current');
      });
      // Update topbar title
      if (topbarTitle && PAGE_TITLES[page]) {
        if (page === 'dashboard') {
          topbarTitle.setAttribute('data-i18n', 'title_overview');
          topbarTitle.textContent = (TRANSLATIONS[currentLang] || TRANSLATIONS.en || {}).title_overview || PAGE_TITLES.dashboard;
        } else {
          // The overview translation must not overwrite a different route title.
          topbarTitle.removeAttribute('data-i18n');
          topbarTitle.textContent = PAGE_TITLES[page];
        }
      }
      // Save active page
      try { localStorage.setItem('active_page', page); } catch { }
      // Close mobile sidebar
      setDrawer(false, sidebar.classList.contains('is-open'));
      // Scroll to top
      const content = qs('.content');
      if (content) content.scrollTop = 0;
    }

    // Attach click handlers to sidebar links
    sidebarLinks.forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        navigateTo(link.dataset.page);
      });
    });

    // Overview shortcuts share the same route state as sidebar navigation.
    doc.querySelectorAll('button[data-overview-page]').forEach(button => {
      button.addEventListener('click', () => {
        const page = button.dataset.overviewPage;
        if (!Object.prototype.hasOwnProperty.call(PAGE_TITLES, page)) return;
        navigateTo(page);
        if (topbarTitle) {
          topbarTitle.setAttribute('tabindex', '-1');
          topbarTitle.focus({ preventScroll: true });
        }
      });
    });

    // Restore last active page
    let savedPage;
    try { savedPage = localStorage.getItem('active_page'); } catch { }
    if (savedPage && doc.querySelector('.page-section[data-page="' + savedPage + '"]')) {
      navigateTo(savedPage);
    }

    // Expose for programmatic navigation (e.g. from chat or cards)
    window.navigateTo = navigateTo;
  }

  function initLanguage() {
    const select = doc.getElementById('langSelect');
    const settingsSelect = doc.getElementById('settingsLangSelect');
    if (!select) return;
    if (!LANGUAGE_CONFIG[currentLang]) currentLang = 'en';
    select.value = currentLang;
    if (settingsSelect) settingsSelect.value = currentLang;

    // Initial UI text update
    updateUIText(currentLang);

    function applyLang(val) {
      if (!LANGUAGE_CONFIG[val]) return;
      currentLang = val;
      try {
        localStorage.setItem('lang', currentLang);
        localStorage.setItem('agrishield_lang', currentLang);
      } catch { /* ignore */ }
      if (window.AgriShield) {
        window.AgriShield.selectedLanguage = val;
        window.AgriShield.selectedLanguageName = LANGUAGE_CONFIG[val]?.label || 'English';
      }
      updateUIText(currentLang);

      // Sync speech recognition language
      if (window._agriRecognition) {
        window._agriRecognition.lang = LANGUAGE_CONFIG[val]?.locale || 'en-US';
      }

      // Sync VoiceAssistant language
      if (window._agriVoiceAssistant && window._agriVoiceAssistant.setLanguage) {
        window._agriVoiceAssistant.setLanguage(val);
      }

      // Keep both selectors in sync
      select.value = val;
      if (settingsSelect) settingsSelect.value = val;

      // Voice confirmation in the newly selected language
      announceLanguageChange(val);
    }

    select.addEventListener('change', () => applyLang(select.value));
    if (settingsSelect) {
      settingsSelect.addEventListener('change', () => applyLang(settingsSelect.value));
    }
  }

  function announceLanguageChange(langCode) {
    const greetings = {
      en: 'Language changed to English.',
      hi: 'भाषा हिंदी में बदल गई।',
      te: 'భాష తెలుగులోకి మారింది.',
      ta: 'மொழி தமிழுக்கு மாற்றப்பட்டது.',
      kn: 'ಭಾಷೆ ಕನ್ನಡಕ್ಕೆ ಬದಲಾಯಿಸಲಾಗಿದೆ.',
      mr: 'भाषा मराठीत बदलली.',
    };
    const msg = greetings[langCode];
    if (!msg) return;
    const label = LANGUAGE_CONFIG[langCode]?.label || 'English';
    setTimeout(() => speakAI(msg, label), 600);
  }

  function updateUIText(langCode) {
    // Sync global state with the i18n engine
    window.AgriShield_currentLang = langCode;

    // Use the new translation engine if available
    if (window.i18n && window.i18n.applyTranslations) {
      window.i18n.applyTranslations();
    } else {
      // Fallback: manual DOM translation
      var langData = TRANSLATIONS[langCode] || TRANSLATIONS.en || {};

      qsa('[data-i18n]').forEach(function (el) {
        var key = el.getAttribute('data-i18n');
        var val = langData[key] || (TRANSLATIONS.en || {})[key];
        if (!val && window.i18n) val = window.i18n.formatMissingKey(key);
        if (val) el.textContent = val;
      });

      qsa('[data-i18n-placeholder]').forEach(function (el) {
        var key = el.getAttribute('data-i18n-placeholder');
        var val = langData[key] || (TRANSLATIONS.en || {})[key];
        if (val) el.placeholder = val;
      });

      qsa('[data-i18n-title]').forEach(function (el) {
        var key = el.getAttribute('data-i18n-title');
        var val = langData[key] || (TRANSLATIONS.en || {})[key];
        if (val) el.title = val;
      });
    }

    // Sidebar links (icon + text)
    qsa('.sidebar-link').forEach(function (link) {
      var section = link.getAttribute('data-page') || link.getAttribute('data-section');
      if (!section) return;
      var key = section.replace(/-/g, '_') + '_label';
      var langData = TRANSLATIONS[langCode] || TRANSLATIONS.en || {};
      var val = langData[key] || (TRANSLATIONS.en || {})[key];
      if (!val && window.i18n) val = window.i18n.t(key);
      if (!val) return;
      var labelSpan = link.querySelector('.sidebar-label');
      if (labelSpan) {
        labelSpan.textContent = val;
      }
    });
  }

  /* ═══════ STICKY CTA ═══════ */
  function initStickyCta() {
    const sticky = doc.getElementById('stickyCta');
    if (!sticky) return;
    window.addEventListener('scroll', () => { sticky.classList.toggle('visible', window.scrollY > 600); });
  }

  /* ═══════ ANIMATED COUNTERS ═══════ */
  function initCounters() {
    const items = qsa('[data-count]');
    if (!items.length) return;
    const observer = new IntersectionObserver((entries, obs) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const target = parseFloat(el.dataset.count);
        const suffix = el.dataset.suffix || '';
        const duration = 1200;
        const start = performance.now();
        function tick(now) {
          const progress = Math.min((now - start) / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          const current = target * eased;
          el.textContent = (target >= 1000 ? Math.round(current).toLocaleString() : Math.round(current)) + (suffix || '+');
          if (progress < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
        obs.unobserve(el);
      });
    }, { threshold: 0.4 });
    items.forEach(el => observer.observe(el));
  }

  /* ═══════ SCROLL REVEAL ═══════ */
  function initReveal() {
    const revealEls = [...qsa('.module-card'), ...qsa('.why-card'), ...qsa('.testimonial-card'), ...qsa('.visual-card'), ...qsa('.about-feat'), ...qsa('.stat-item')];
    revealEls.forEach(el => el.classList.add('reveal'));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => { if (entry.isIntersecting) entry.target.classList.add('visible'); });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach((el, i) => { el.style.transitionDelay = `${(i % 3) * 100}ms`; observer.observe(el); });
  }

  /* ═══════ HERO PARTICLES ═══════ */
  function initParticles() {
    const container = doc.getElementById('heroParticles');
    if (!container) return;
    for (let i = 0; i < 20; i++) {
      const p = doc.createElement('div');
      const size = Math.random() * 4 + 2;
      p.style.cssText = `position:absolute;width:${size}px;height:${size}px;border-radius:50%;background:rgba(31,122,90,${Math.random() * 0.12 + 0.04});left:${Math.random() * 100}%;top:${Math.random() * 100}%;animation:float-particle ${Math.random() * 8 + 6}s ease-in-out infinite;animation-delay:${Math.random() * -10}s;`;
      container.appendChild(p);
    }
    if (!doc.getElementById('particleStyles')) {
      const style = doc.createElement('style');
      style.id = 'particleStyles';
      style.textContent = `@keyframes float-particle{0%,100%{transform:translate(0,0) scale(1);opacity:.6}25%{transform:translate(${Math.random() * 30}px,-${Math.random() * 40}px) scale(1.2);opacity:.8}50%{transform:translate(-${Math.random() * 20}px,${Math.random() * 30}px) scale(.8);opacity:.4}75%{transform:translate(${Math.random() * 25}px,${Math.random() * 20}px) scale(1.1);opacity:.7}}`;
      doc.head.appendChild(style);
    }
  }

  /* ═══════ MINI GAUGE (Landing Page) ═══════ */
  function initMiniGauge() {
    const canvas = doc.getElementById('miniGauge');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const cx = 60, cy = 60, r = 46, value = 0.68;
    function draw(progress) {
      ctx.clearRect(0, 0, 120, 120);
      ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.stroke();
      const endAngle = Math.PI * 0.75 + Math.PI * 1.5 * value * progress;
      ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.75, endAngle);
      const grad = ctx.createLinearGradient(0, 0, 120, 120); grad.addColorStop(0, '#E67E22'); grad.addColorStop(1, '#4FB286');
      ctx.strokeStyle = grad; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.stroke();
      ctx.fillStyle = '#1A1D21'; ctx.font = '700 22px "JetBrains Mono",monospace'; ctx.textAlign = 'center'; ctx.fillText((value * progress).toFixed(2), cx, cy + 4);
      ctx.fillStyle = '#9CA3AF'; ctx.font = '500 10px "Plus Jakarta Sans",sans-serif'; ctx.fillText('Risk Score', cx, cy + 18);
    }
    let prog = 0;
    function animate() { prog += 0.025; draw(Math.min(prog, 1)); if (prog < 1) requestAnimationFrame(animate); }
    const observer = new IntersectionObserver((entries) => { entries.forEach(e => { if (e.isIntersecting) { requestAnimationFrame(animate); observer.unobserve(canvas); } }); }, { threshold: 0.3 });
    observer.observe(canvas);
  }

  /* ═══════ MINI RAIN CHART (Landing Page) ═══════ */
  function initMiniRainChart() {
    const canvas = doc.getElementById('miniRainChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const actual = [5, 8, 7, 12, 18, 15, 11, 9, 14, 10], baseline = [7, 7, 7, 8, 10, 11, 10, 9, 9, 9], maxVal = 22;
    const pad = { t: 10, r: 10, b: 14, l: 24 }, cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    function mapX(i) { return pad.l + (i / (actual.length - 1)) * cw; }
    function mapY(v) { return pad.t + ch - (v / maxVal) * ch; }
    function drawChart(progress) {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,0.04)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      for (let i = 0; i <= 4; i++) { const y = pad.t + (ch / 4) * i; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); }
      ctx.setLineDash([]);
      const aData = actual.map(v => v * progress);
      ctx.beginPath(); aData.forEach((v, i) => { const x = mapX(i), y = mapY(v); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
      ctx.lineTo(mapX(aData.length - 1), h - pad.b); ctx.lineTo(pad.l, h - pad.b); ctx.closePath();
      const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b); grad.addColorStop(0, 'rgba(31,122,90,0.2)'); grad.addColorStop(1, 'rgba(31,122,90,0)');
      ctx.fillStyle = grad; ctx.fill();
      ctx.beginPath(); aData.forEach((v, i) => { const x = mapX(i), y = mapY(v); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }); ctx.strokeStyle = '#1F7A5A'; ctx.lineWidth = 2; ctx.stroke();
      const bData = baseline.map(v => v * progress);
      ctx.beginPath(); bData.forEach((v, i) => { const x = mapX(i), y = mapY(v); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }); ctx.strokeStyle = '#9CA3AF'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
    }
    let prog = 0;
    function anim() { prog += 0.03; drawChart(Math.min(prog, 1)); if (prog < 1) requestAnimationFrame(anim); }
    const observer = new IntersectionObserver((entries) => { entries.forEach(e => { if (e.isIntersecting) { requestAnimationFrame(anim); observer.unobserve(canvas); } }); }, { threshold: 0.3 });
    observer.observe(canvas);
  }

  /* ═══════ CTA EMAIL ═══════ */
  function initCtaForm() {
    const btn = doc.getElementById('ctaSubmit'), input = doc.getElementById('ctaEmail');
    if (!btn || !input) return;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      btn.innerHTML = '<span>✓ Request Sent</span>'; btn.style.background = '#4FB286'; input.value = '';
      setTimeout(() => { btn.innerHTML = '<span>Request Enterprise Demo</span><span class="btn-arrow-icon"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'; btn.style.background = ''; }, 3000);
    });
  }

  /* ═══════ FOOTER YEAR ═══════ */
  function initYear() { const el = doc.getElementById('footerYear'); if (el) el.textContent = new Date().getFullYear(); }

  /* ═══════════════════════════════════════════════
     DASHBOARD PAGE — ML Integration + AI Advisory
     ═══════════════════════════════════════════════ */

  function initDashboard() {
    const shell = qs('.app-shell');
    if (!shell) return;

    initUploadZone();
    const advisoryButton = doc.getElementById('requestAdvisoryBtn');
    const advisoryConfigStatus = doc.getElementById('advisoryConfigStatus');
    if (advisoryConfigStatus) advisoryConfigStatus.hidden = Boolean(AI_BASE);
    if (advisoryButton) {
      advisoryButton.disabled = !AI_BASE;
      advisoryButton.addEventListener('click', () => {
        if (AI_BASE && lastPrediction) generateAdvisory(lastPrediction);
      });
    }
    initRiskChart();
    initRainChart();
    initChatWidget();
    initCropRiskForecast();
    initRainfallIntelligence();
  }

  /* ─── Upload Zone with ML Integration ─── */
  function initUploadZone() {
    const zone = doc.getElementById('uploadZone');
    const input = doc.getElementById('fileInput');
    const uploadInner = doc.getElementById('uploadInner');
    const uploadPreview = doc.getElementById('uploadPreview');
    const previewImage = doc.getElementById('previewImage');
    const previewName = doc.getElementById('previewName');
    const previewSize = doc.getElementById('previewSize');
    const uploadActions = doc.getElementById('uploadActions');
    const analyzeBtn = doc.getElementById('analyzeBtn');
    const clearBtn = doc.getElementById('clearBtn');
    const uploadLoading = doc.getElementById('uploadLoading');
    const progressFill = doc.getElementById('progressFill');
    const uploadError = doc.getElementById('uploadError');
    const errorMessage = doc.getElementById('errorMessage');
    const retryBtn = doc.getElementById('retryBtn');

    if (!zone || !input) return;
    const apiStatus = doc.getElementById('legacyApiConfigurationStatus');
    if (apiStatus) apiStatus.hidden = Boolean(PREDICT_URL);

    // Commit a selection only after its preview can actually be decoded.
    // A failed or superseded read must never leave a different file behind
    // the visible preview or allow the previous photo to be submitted.
    let selectionRevision = 0;
    function resetSelection() {
      ++selectionRevision;
      selectedFile = null;
      input.value = '';
      previewImage.removeAttribute('src');
      previewName.textContent = '';
      previewSize.textContent = '';
      uploadInner.style.display = 'block';
      uploadPreview.style.display = 'none';
      uploadActions.style.display = 'none';
      uploadLoading.style.display = 'none';
      uploadError.style.display = 'none';
      analyzeBtn.disabled = true;
      hideResultCards();
    }

    async function handleFile(file) {
      if (!file || isAnalyzing) return;
      resetSelection();
      const revision = selectionRevision;
      const valid = ['image/png', 'image/jpeg', 'image/jpg'];
      if (!valid.includes(file.type)) { toast('Please upload a PNG or JPEG image.'); return; }
      if (file.size > MAX_FILE_SIZE) { toast('File too large. Max 10 MB.'); return; }
      if (!file.size) { toast('This file is empty. Choose another photo.'); return; }

      try {
        const src = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reader.onabort = () => reject(new Error('Photo read failed'));
          reader.readAsDataURL(file);
        });
        if (revision !== selectionRevision || isAnalyzing) return;
        const preview = new Image();
        preview.src = src;
        await preview.decode();
        if (revision !== selectionRevision || isAnalyzing) return;
        if (!preview.naturalWidth || !preview.naturalHeight ||
            preview.naturalWidth * preview.naturalHeight > 20_000_000) {
          toast('Choose a valid photo no larger than 20 megapixels.');
          return;
        }
        selectedFile = file;
        previewImage.src = src;
        previewName.textContent = file.name;
        previewSize.textContent = formatBytes(file.size);
        uploadInner.style.display = 'none';
        uploadPreview.style.display = 'block';
        uploadActions.style.display = 'flex';
        analyzeBtn.disabled = !PREDICT_URL;
      } catch {
        if (revision === selectionRevision && !isAnalyzing)
          toast('Could not read that image. Choose another photo.');
      }
    }

    input.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) handleFile(file);
    });

    ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('is-dragging'); }));
    ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('is-dragging'); }));
    zone.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.[0]) handleFile(e.dataTransfer.files[0]); });

    // Clear button
    clearBtn.addEventListener('click', () => {
      if (!isAnalyzing) resetSelection();
    });

    // Retry button
    retryBtn.addEventListener('click', () => {
      uploadError.style.display = 'none';
      if (selectedFile && !isAnalyzing) runPrediction();
    });

    // Analyze button
    analyzeBtn.addEventListener('click', () => {
      if (!selectedFile || isAnalyzing) return;
      runPrediction();
    });

    // ── Run Prediction ──
    async function runPrediction() {
      if (!PREDICT_URL || !selectedFile || isAnalyzing) return;
      const analysisFile = selectedFile;
      isAnalyzing = true;
      analyzeBtn.disabled = true;
      uploadActions.style.display = 'none';
      uploadError.style.display = 'none';
      uploadLoading.style.display = 'block';
      hideResultCards();
      detectionSource = 'ml';

      // Animate progress
      let progress = 0;
      const interval = setInterval(() => {
        progress += Math.random() * 15;
        if (progress > 90) progress = 90;
        progressFill.style.width = progress + '%';
      }, 250);

      try {
        const formData = new FormData();
        formData.append('file', analysisFile);

        const res = await fetch(PREDICT_URL, { method: 'POST', body: formData });

        clearInterval(interval);
        progressFill.style.width = '100%';

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Server error: ' + res.status);
        }

        const invalidResult = () => new Error('Model result unavailable: invalid classification response.');
        let data;
        try { data = await res.json(); }
        catch { throw invalidResult(); }
        const validScore = score => typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1;
        const labelName = label => label.replace(/[_\s]+/g, ' ').trim();
        const validClass = label => typeof label === 'string' && label.length <= 200 && Boolean(labelName(label));
        const ranked = data?.top_3_predictions;
        if (!validClass(data?.predicted_class) || !validScore(data.confidence) ||
            !Array.isArray(ranked) || ranked.length < 1 || ranked.length > 3) throw invalidResult();
        const names = new Set();
        let mass = 0;
        for (const [index, item] of ranked.entries()) {
          if (!validClass(item?.class) || !validScore(item.confidence)) throw invalidResult();
          const label = labelName(item.class);
          if (names.has(label) || (index && item.confidence > ranked[index - 1].confidence)) throw invalidResult();
          names.add(label);
          mass += item.confidence;
        }
        // A ranked response must agree with the leading class and score.
        // Match the backend's full-distribution tolerance for partial score mass.
        if (mass > 1.00011 + 1e-12 || ranked[0].class !== data.predicted_class ||
            ranked[0].confidence !== data.confidence) throw invalidResult();
        lastPrediction = data;

        // A low score is inconclusive. Never substitute a generated label or
        // self-reported AI confidence for the actual model result.
        if (data.confidence < 0.40) {
          let message = 'The crop model is inconclusive (' + (data.confidence * 100).toFixed(3) +
            '% top candidate). Upload a clearer photo or seek expert identification.';
          lastPrediction = null;
          lastAdvisory = null;
          updateChatContext(null);
          if (window.AgriShield) {
            window.AgriShield.detectedDisease = null;
            window.AgriShield.detectedCrop = null;
            window.AgriShield.detectedConfidence = null;
            window.AgriShield.detectionSource = 'ml_inconclusive';
          }
          if (window.AgriShieldAI &&
              window.confirm('The crop model is inconclusive. Send this photo to the external AI Vision service (Puter) for an unverified second opinion?')) {
            try {
              const base64 = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.readAsDataURL(analysisFile);
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
              });
              const suggestion = await window.AgriShieldAI.analyzeImageWithVisionAI(base64);
              if (suggestion && suggestion.source === 'vision_puter' &&
                  typeof suggestion.crop === 'string' && typeof suggestion.disease === 'string') {
                message += ' Unverified AI suggestion: ' + suggestion.crop + ' / ' + suggestion.disease +
                  '. This is not a diagnosis or a measured confidence score.';
              } else {
                message += ' The AI Vision second opinion was unavailable.';
              }
            } catch {
              message += ' The AI Vision second opinion was unavailable.';
            }
          }
          // Existing error/status surface, no generated diagnosis or treatment cards.
          uploadLoading.style.display = 'none';
          uploadActions.style.display = 'flex';
          progressFill.style.width = '0%';
          errorMessage.textContent = message;
          uploadError.style.display = 'block';
          return;
        }

        await new Promise(r => setTimeout(r, 400));

        uploadLoading.style.display = 'none';
        uploadActions.style.display = 'flex';
        progressFill.style.width = '0%';

        // Update all dashboard cards
        displayPredictionResults(data);

        // Sync state with global AgriShield
        if (window.AgriShield) {
          window.AgriShield.detectedDisease = data.predicted_class.replace(/_+/g, ' ');
          window.AgriShield.detectedCrop = extractPlantName(data.predicted_class);
          window.AgriShield.detectedConfidence = data.confidence;
          window.AgriShield.detectionSource = detectionSource;
        }

        // Structured AI advice is optional; the treatment page has a request button.
        // A model score never starts treatment or establishes recovery.
        // Update chat context
        updateChatContext(data);

      } catch (err) {
        clearInterval(interval);
        uploadLoading.style.display = 'none';
        uploadActions.style.display = 'flex';
        progressFill.style.width = '0%';
        errorMessage.textContent = err.message || 'Prediction service unavailable. Please try again.';
        uploadError.style.display = 'block';
      } finally {
        isAnalyzing = false;
        analyzeBtn.disabled = false;
      }
    }
  }

  /* ─── Display Prediction Results ─── */
  function displayPredictionResults(data) {
    const { predicted_class, confidence, top_3_predictions } = data;
    const confPercent = Math.round(confidence * 100);
    const plantData = getPlantData(predicted_class);
    const healthy = isHealthy(predicted_class);

    // 1️⃣ Update Confidence Display (risk score card)
    const confDisplay = doc.getElementById('confidenceDisplay');
    const riskChartWrap = doc.getElementById('riskChartWrap');
    const chartLegend = doc.getElementById('chartLegend');
    const confArc = doc.getElementById('confArc');
    const confPercentEl = doc.getElementById('confPercent');
    const confDisease = doc.getElementById('confDisease');
    const confRiskBadge = doc.getElementById('confRiskBadge');
    const riskSubtitle = doc.getElementById('riskSubtitle');
    const riskChip = doc.getElementById('riskChip');

    riskChartWrap.style.display = 'none';
    chartLegend.style.display = 'none';
    confDisplay.style.display = 'flex';
    const overviewExample = doc.getElementById('overviewRiskExample');
    if (overviewExample) overviewExample.hidden = true;
    doc.getElementById('riskHeading').textContent = 'Crop image model result';
    riskSubtitle.textContent = 'Model score from the uploaded image; not a diagnosis, severity or field-risk estimate.';
    riskChip.textContent = 'Model output';

    // Animate gauge
    const totalLen = 326;
    const arcLen = (confPercent / 100) * totalLen;
    confArc.style.transition = 'stroke-dasharray 1.2s ease';
    confArc.setAttribute('stroke-dasharray', arcLen + ' ' + totalLen);

    // Display the measured model output directly; no stale animation callbacks.
    confPercentEl.textContent = (confidence * 100).toFixed(1) + '%';

    // Disease name
    confDisease.textContent = predicted_class.replace(/_+/g, ' ');

    // Detection Source Badge (P5)
    let sourceBadge = doc.getElementById('detectionSourceBadge');
    if (!sourceBadge) {
      sourceBadge = doc.createElement('div');
      sourceBadge.id = 'detectionSourceBadge';
      sourceBadge.className = 'detection-source-badge';
      const confDetails = doc.querySelector('.confidence-details');
      if (confDetails) confDetails.prepend(sourceBadge);
    }
    if (detectionSource === 'gemini-vision') {
      sourceBadge.innerHTML = '✨ AI Vision Detection';
      sourceBadge.className = 'detection-source-badge vision-source';
    } else {
      sourceBadge.innerHTML = '🧠 ML Model Detection';
      sourceBadge.className = 'detection-source-badge ml-source';
    }
    sourceBadge.style.display = 'inline-flex';

    // Classifier output is not calibrated field risk.
    confRiskBadge.className = 'risk-badge';
    confRiskBadge.textContent = 'Not assessed';

    // 2️⃣ Plant Health Card
    const healthCard = doc.getElementById('plantHealthCard');
    const healthIcon = doc.getElementById('healthIcon');
    const healthLabel = doc.getElementById('healthLabel');
    const healthExplanation = doc.getElementById('healthExplanation');
    healthCard.style.display = 'flex';

    if (healthy) {
      healthCard.classList.remove('disease');
      healthIcon.textContent = '🔎';
      healthLabel.textContent = 'Healthy-class candidate';
      healthLabel.className = 'health-label';
      healthExplanation.textContent = `The model's leading candidate is a healthy ${plantData.displayName} class (model score ${(confidence * 100).toFixed(1)}%). This does not rule out disease or establish overall crop health. Check the plant and surrounding crop.`;
    } else {
      healthCard.classList.remove('disease');
      healthIcon.textContent = '🔎';
      healthLabel.textContent = 'Disease-class candidate';
      healthLabel.className = 'health-label';
      healthExplanation.textContent = `Leading model candidate: ${predicted_class.replace(/_+/g, ' ')} (model score ${(confidence * 100).toFixed(1)}%). A model score is not a confirmed diagnosis. Compare the alternatives and seek expert identification before treatment.`;
    }

    // 3️⃣ Top 3 Predictions
    const topPredCard = doc.getElementById('topPredCard');
    const top3List = doc.getElementById('top3List');
    topPredCard.style.display = 'flex';
    top3List.innerHTML = '';
    top_3_predictions.forEach((item, i) => {
      const el = doc.createElement('div');
      el.className = 'top3-item';
      for (const [className, value] of [
        ['top3-rank', i + 1],
        ['top3-class', item.class.replace(/_+/g, ' ')],
        ['top3-conf', (item.confidence * 100).toFixed(1) + '%']
      ]) {
        const span = doc.createElement('span');
        span.className = className;
        span.textContent = value;
        el.appendChild(span);
      }
      top3List.appendChild(el);
    });

    // Severity requires observations of affected area and progression, not classifier score.
    doc.getElementById('severityCard').style.display = 'flex';
    doc.getElementById('severityBadge').className = 'severity-level-badge';
    doc.getElementById('severityIcon').textContent = '—';
    doc.getElementById('severityText').textContent = 'NOT ASSESSED';
    doc.getElementById('severityExplanation').textContent =
      'This image classifier does not measure affected area, disease pressure, or progression. Assess symptoms on the plant and seek local expert guidance.';

    // 5️⃣ Plant Profile
    const profileCard = doc.getElementById('plantProfileCard');
    profileCard.style.display = 'flex';
    doc.getElementById('pfName').textContent = plantData.displayName;
    doc.getElementById('plantReferenceStatus').textContent = plantData.referenceAvailable ?
      'Bundled general reference for this unconfirmed crop candidate; not a field measurement or verified growing recommendation.' :
      'No bundled crop reference matches this model candidate. Crop identity is unconfirmed; growing conditions and threats are unavailable.';
    doc.getElementById('pfSciName').textContent = plantData.sciName;
    doc.getElementById('pfCommon').textContent = plantData.common;
    doc.getElementById('pfGenus').textContent = plantData.genus;
    doc.getElementById('pfFamily').textContent = plantData.family;
    doc.getElementById('pfOrder').textContent = plantData.order;
    doc.getElementById('pfClass').textContent = plantData.plantClass;

    // 6️⃣ Environment Conditions
    const envCard = doc.getElementById('envCard');
    envCard.style.display = 'flex';
    doc.getElementById('envSun').textContent = plantData.sunlight;
    doc.getElementById('envSoil').textContent = plantData.soil;
    doc.getElementById('envPH').textContent = plantData.ph;
    doc.getElementById('envTemp').textContent = plantData.temp;
    doc.getElementById('envWater').textContent = plantData.water;
    doc.getElementById('envRepot').textContent = plantData.repot;

    // 7️⃣ Pests & Diseases
    const pestsCard = doc.getElementById('pestsCard');
    pestsCard.style.display = 'flex';
    const pestList = doc.getElementById('pestList');
    const diseaseList = doc.getElementById('diseaseList');
    pestList.innerHTML = '';
    diseaseList.innerHTML = '';
    plantData.pests.forEach(p => { const li = doc.createElement('li'); li.textContent = p; pestList.appendChild(li); });
    plantData.diseases.forEach(d => { const li = doc.createElement('li'); li.textContent = d; diseaseList.appendChild(li); });

    // 8️⃣ Advisory Card (show it, content filled by generateAdvisory)
    doc.getElementById('advisoryCard').style.display = 'flex';

    // 9️⃣ Uses & Culture
    const usesCard = doc.getElementById('usesCard');
    usesCard.style.display = 'flex';
    doc.getElementById('plantUses').textContent = plantData.uses;
    doc.getElementById('plantCulture').textContent = plantData.culture;

    // Similar plants
    const similarGrid = doc.getElementById('similarPlants');
    similarGrid.innerHTML = '';
    const plantEmojis = { Tomato: '🍅', Pepper: '🌶️', Potato: '🥔', Corn: '🌽', Apple: '🍎', Grape: '🍇', Strawberry: '🍓', Peach: '🍑', Cherry: '🍒', Eggplant: '🍆', Peanut: '🥜', Lentil: '🫘', Chickpea: '🫛', Cucumber: '🥒', Melon: '🍈', Zucchini: '🥒', Pear: '🍐', Plum: '🫐', Nectarine: '🍑', Apricot: '🍑', Sorghum: '🌾', Wheat: '🌾', Rice: '🌾', Blueberry: '🫐', Raspberry: '🫐', Blackberry: '🫐', Currant: '🫐', Chili: '🌶️', 'Sweet Potato': '🍠' };
    (plantData.similar || []).forEach(name => {
      const item = doc.createElement('div');
      item.className = 'similar-plant-item';
      item.innerHTML = `<span>${plantEmojis[name] || '🌱'}</span>${name}`;
      similarGrid.appendChild(item);
    });

    // Keep the field-risk panel separate; a classifier score is not a field risk.
    // Preserve treatment/recovery/fertilizer panels with honest, case-independent guidance.
    doc.getElementById('treatmentCard').style.display = 'flex';
    doc.getElementById('recoveryCard').style.display = 'flex';
    doc.getElementById('fertilizerCard').style.display = 'flex';
    generateTreatmentPlan(data);
    generateRecoveryTimeline(data);
    _applyFertilizerFallback();

    // Hide empty state placeholders now that we have data
    const plantEmpty = doc.getElementById('plantEmptyState');
    const treatmentEmpty = doc.getElementById('treatmentEmptyState');
    if (plantEmpty) plantEmpty.style.display = 'none';
    if (treatmentEmpty) treatmentEmpty.style.display = 'none';

    // 🔊 Announce detection result in the current UI language
    announceDetectionResult(data);
  }

  function announceDetectionResult(data) {
    if (!data?.predicted_class) return;
    const candidate = data.predicted_class.replace(/_+/g, ' ');
    const score = (data.confidence * 100).toFixed(1);
    const messages = {
      en: `Model candidate: ${candidate}. Model score ${score} percent. Not a confirmed diagnosis.`,
      hi: `मॉडल का संभावित वर्ग: ${candidate}। स्कोर ${score} प्रतिशत। यह पक्का निदान नहीं है।`,
      te: `మోడల్ సూచించిన వర్గం: ${candidate}. స్కోరు ${score} శాతం. ఇది నిర్ధారిత నిర్ధారణ కాదు.`,
      ta: `மாதிரி பரிந்துரைத்த வகை: ${candidate}. மதிப்பெண் ${score} சதவீதம். இது உறுதியான நோயறிதல் அல்ல.`,
      kn: `ಮಾದರಿಯ ಸೂಚಿಸಿದ ವರ್ಗ: ${candidate}. ಅಂಕ ${score} ಶೇಕಡಾ. ಇದು ದೃಢಪಟ್ಟ ರೋಗನಿರ್ಣಯವಲ್ಲ.`,
      mr: `मॉडेलचा संभाव्य वर्ग: ${candidate}. स्कोअर ${score} टक्के. हे खात्रीशीर निदान नाही.`,
    };
    const msg = messages[currentLang] || messages.en;
    const label = LANGUAGE_CONFIG[currentLang]?.label || 'English';
    setTimeout(() => { if (lastPrediction === data) speakAI(msg, label); }, 1000);
  }

  function hideResultCards() {
    lastPrediction = null;
    lastAdvisory = null;
    _advisoryPending = false;
    _fertilizerPending = false;
    updateChatContext(null);
    if (window.AgriShield) {
      window.AgriShield.detectedDisease = null;
      window.AgriShield.detectedCrop = null;
      window.AgriShield.detectedConfidence = null;
      window.AgriShield.detectionSource = null;
    }
    const ids = ['plantHealthCard', 'topPredCard', 'severityCard', 'plantProfileCard', 'envCard', 'pestsCard', 'advisoryCard', 'usesCard', 'treatmentCard', 'recoveryCard', 'fertilizerCard'];
    ids.forEach(id => { const el = doc.getElementById(id); if (el) el.style.display = 'none'; });
    // Restore empty state placeholders
    const plantEmpty = doc.getElementById('plantEmptyState');
    const treatmentEmpty = doc.getElementById('treatmentEmptyState');
    if (plantEmpty) plantEmpty.style.display = '';
    if (treatmentEmpty) treatmentEmpty.style.display = '';
    // Reset risk chart
    const confDisplay = doc.getElementById('confidenceDisplay');
    const riskChartWrap = doc.getElementById('riskChartWrap');
    const chartLegend = doc.getElementById('chartLegend');
    if (confDisplay) confDisplay.style.display = 'none';
    if (riskChartWrap) riskChartWrap.style.display = 'block';
    if (chartLegend) chartLegend.style.display = 'flex';
    const overviewExample = doc.getElementById('overviewRiskExample');
    if (overviewExample) { overviewExample.hidden = false; overviewExample.open = false; }
    const riskHeading = doc.getElementById('riskHeading');
    const riskSubtitle = doc.getElementById('riskSubtitle');
    const riskChip = doc.getElementById('riskChip');
    if (riskHeading) riskHeading.textContent = 'Illustrative field risk trend';
    if (riskSubtitle) riskSubtitle.textContent = 'Example data only; not a measured field-risk trend.';
    if (riskChip) riskChip.textContent = 'Example';
    // Reset advisory
    resetAdvisory();
    resetTreatment();
    resetFertilizer();
  }

  function resetAdvisory() {
    const ph = doc.getElementById('advisoryPlaceholder');
    const ld = doc.getElementById('advisoryLoading');
    const ct = doc.getElementById('advisoryContent');
    const er = doc.getElementById('advisoryError');
    const ac = doc.getElementById('advisoryActions');
    if (ph) ph.style.display = 'block';
    if (ld) ld.style.display = 'none';
    if (ct) { ct.style.display = 'none'; ct.innerHTML = ''; }
    if (er) er.style.display = 'none';
    if (ac) ac.style.display = 'none';
  }

  function resetTreatment() {
    ['treatImmediate', 'treatOrganic', 'treatChemical', 'treatPrevention', 'treatRecovery'].forEach(id => {
      const el = doc.getElementById(id); if (el) el.textContent = '—';
    });
    const tl = doc.getElementById('treatmentLoading');
    const tb = doc.getElementById('treatmentBody');
    if (tl) tl.style.display = 'none';
    if (tb) tb.style.display = 'flex';
  }

  function resetFertilizer() {
    ['fertName', 'fertNPK', 'fertMethod', 'fertFrequency'].forEach(id => {
      const el = doc.getElementById(id); if (el) el.textContent = '—';
    });
    const fl = doc.getElementById('fertilizerLoading');
    const fb = doc.getElementById('fertilizerBody');
    if (fl) fl.style.display = 'none';
    if (fb) fb.style.display = 'flex';
    const row = doc.getElementById('fertRecoveryRow');
    const detail = doc.getElementById('fertRecoveryHelp');
    if (row) row.style.display = 'none';
    if (detail) { detail.textContent = '—'; detail.style.display = 'none'; }
  }

  function animateValue(el, start, end, duration, formatter) {
    const startTime = performance.now();
    function update(currentTime) {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = formatter(Math.round(start + (end - start) * eased));
      if (progress < 1) requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
  }

  /* ─── AI Helper: Gemini backend with Smart Caching ─── */
  async function callAdvisoryAI(payload) {
    if (!AI_BASE) throw new Error('Optional AI service not configured.');
    // Use the cached Gemini Advisory service if available
    if (window.GeminiAdvisory && typeof window.GeminiAdvisory.getAdvisory === 'function') {
      const advisory = await window.GeminiAdvisory.getAdvisory(
        payload.plant,
        payload.disease,
        parseFloat(payload.confidence) || 0,
        'India',
        payload.language || 'English'
      );
      if (advisory) {
        // Map the cached advisory result to the expected format
        return {
          advisory_markdown: advisory.advisoryMarkdown || '',
          immediate: advisory.immediate || (advisory.organicTreatment || []).join('. '),
          organic: (advisory.organicTreatment || []).join('. '),
          chemical: (advisory.chemicalTreatment || []).join('. '),
          prevention: (advisory.preventionTips || []).join('. '),
          recovery: advisory.recoveryTimeline || '',
          fertilizer: advisory.fertilizerRecommendation || '',
          source: advisory.source || 'cached'
        };
      }
    }

    // Fallback: direct API call
    const res = await fetch(AI_BASE + '/advisory', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'AI advisory request failed');
    }
    return res.json();
  }

  async function callChatAI(payload) {
    if (!AI_BASE) throw new Error('Optional AI service not configured.');
    // Use the ChatbotService if available
    if (window.ChatbotService && typeof window.ChatbotService.sendChatMessage === 'function') {
      const response = await window.ChatbotService.sendChatMessage(
        payload.message,
        payload.context ? {
          crop: payload.context.plant,
          disease: payload.context.disease,
          confidence: payload.context.confidence,
          environment: payload.context.environment
        } : {},
        payload.language || 'English'
      );
      return { response };
    }

    // Fallback: direct API call
    const res = await fetch(AI_BASE + '/chat', {
      method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'AI chat request failed');
    }
    return res.json();
  }

  /* ─── Generate AI Advisory (Feature 1: Fixed + Enhanced) ─── */
  let _advisoryPending = false;
  async function generateAdvisory(data) {
    const { predicted_class, confidence } = data;

    // Debounce: skip if already running for the same disease
    if (lastPrediction !== data || _advisoryPending || lastAdvisory) return;
    const request = {};
    _advisoryPending = request;

    const plantData = getPlantData(predicted_class);
    const ph = doc.getElementById('advisoryPlaceholder');
    const ld = doc.getElementById('advisoryLoading');
    const ct = doc.getElementById('advisoryContent');
    const er = doc.getElementById('advisoryError');
    const ac = doc.getElementById('advisoryActions');

    ph.style.display = 'none';
    ld.style.display = 'block';
    ct.style.display = 'none';
    er.style.display = 'none';
    ac.style.display = 'none';

    // Safety timeout for advisory loading
    const safetyTimer = setTimeout(() => {
      if (lastPrediction !== data || _advisoryPending !== request) return;
      console.warn('[AgriShield] Advisory safety timeout reached');
      if (ld) ld.style.display = 'none';
      if (er) er.style.display = 'block';
      _advisoryPending = false;
      // The late provider response cannot revive timed-out advice.
      ph.style.display = 'block';
    }, 20000);

    try {
      const aiPayload = {
        plant: plantData.displayName,
        disease: predicted_class.replace(/_+/g, ' '),
        confidence: (confidence * 100).toFixed(1) + '%',
        language: LANGUAGE_CONFIG[currentLang]?.label || 'English'
      };

      // Use error handler wrapper if available
      const safeCall = window.AIErrorHandler
        ? () => window.AIErrorHandler.safeAICall(
          () => callAdvisoryAI(aiPayload),
          null,
          'Advisory generation failed'
        )
        : () => callAdvisoryAI(aiPayload);

      const ai = await safeCall();
      clearTimeout(safetyTimer);
      if (lastPrediction !== data || _advisoryPending !== request) return;
      if (!ai) throw new Error('Advisory returned null');
      lastAdvisory = ai;

      clearTimeout(safetyTimer);
      ld.style.display = 'none';

      // Prefer structured sections if backend provided them
      const sections = [];
      if (ai.explanation) sections.push('### Disease Explanation\n' + ai.explanation);
      if (ai.causes) sections.push('### Causes\n' + ai.causes);
      if (ai.immediate) sections.push('### Immediate Treatment\n' + ai.immediate);
      if (ai.organic) sections.push('### Organic Remedy\n' + ai.organic);
      if (ai.chemical) sections.push('### Chemical Treatment\n' + ai.chemical);
      if (ai.prevention) sections.push('### Prevention\n' + ai.prevention);
      if (ai.recovery) sections.push('### Recovery Timeline\n' + ai.recovery);
      if (ai.fertilizer) sections.push('### Recommended Fertilizer\n' + ai.fertilizer);

      const advisoryMarkdown = '### Unverified AI suggestions\nThese suggestions are based on a model candidate, not a confirmed diagnosis, field inspection, or measured severity. Confirm with a local agricultural specialist before applying any treatment or fertilizer.\n\n' +
        (sections.length ? sections.join('\n\n') : (ai.advisory_markdown || 'AI advisory could not be generated.'));
      ct.innerHTML = renderMarkdown(advisoryMarkdown);
      ct.style.display = 'block';
      ac.style.display = 'flex';
    } catch (err) {
      if (lastPrediction !== data || _advisoryPending !== request) { clearTimeout(safetyTimer); return; }
      console.error('AI Advisory failed:', err);
      clearTimeout(safetyTimer);
      ld.style.display = 'none';
      if (er) {
        er.style.display = 'block';
      }
      ph.style.display = 'block';
    } finally {
      if (_advisoryPending === request) _advisoryPending = false;
    }

    if (lastPrediction !== data) return;
    // Only explicit AI advice can update the unverified note panels.
    generateTreatmentPlan(data);
    if (lastAdvisory) generateFertilizerPlan(data);
  }

  /* ─── Treatment guidance: never infer a treatment from a classifier score ─── */
  function generateTreatmentPlan(data) {
    if (lastPrediction !== data) return;
    const src = lastAdvisory || {};
    const suggestion = (value, fallback) => typeof value === 'string' && value.trim()
      ? 'Unverified AI suggestion: ' + value
      : fallback;
    doc.getElementById('treatmentLoading').style.display = 'none';
    doc.getElementById('treatmentBody').style.display = 'flex';
    doc.getElementById('treatImmediate').textContent = suggestion(src.immediate, 'Confirm the crop and symptoms with a local agricultural specialist before treating.');
    doc.getElementById('treatOrganic').textContent = suggestion(src.organic, 'Not assessed for this crop.');
    doc.getElementById('treatChemical').textContent = suggestion(src.chemical, 'Not assessed. Confirm the diagnosis and locally approved product label before use.');
    doc.getElementById('treatPrevention').textContent = suggestion(src.prevention, 'Inspect affected and surrounding plants; record symptom changes.');
    doc.getElementById('treatRecovery').textContent = 'Not estimated. Recovery depends on the confirmed cause, extent, growing conditions and response to care.';
  }

  /* ─── Recovery follow-up, not a predicted timeline ─── */
  function generateRecoveryTimeline(data) {
    if (lastPrediction !== data) return;
    doc.getElementById('recoveryDays').textContent = 'Not estimated';
    doc.getElementById('timelineDetection').textContent =
      'Model candidate: ' + data.predicted_class.replace(/_+/g, ' ') + ' (unconfirmed)';
    doc.getElementById('timelineTreatment').textContent = 'Verify symptoms and seek case-specific advice.';
    doc.getElementById('timelineRecovery').textContent = 'Monitor changes after any confirmed care; no recovery date can be predicted here.';
    // No treatment or recovery step is automatically marked active/completed.
    for (const id of ['timelineStep2', 'timelineStep3']) {
      doc.getElementById(id).classList.remove('active', 'completed');
    }
  }

  /* ─── Weather outlook: explicit, bounded provider request ─── */
  const WEATHER_FORECAST_URL = 'https://api.openweathermap.org/data/2.5/forecast';
  const WEATHER_MAX_INTERVALS = 40;
  const WEATHER_MAX_RESPONSE_BYTES = 1024 * 1024;
  // Local display lifetime, not a provider update cadence or measurement timestamp.
  const WEATHER_DISPLAY_TTL_MS = 30 * 60 * 1000;

  async function readWeatherPayload(response) {
    const mediaType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const declaredLength = Number(response.headers.get('content-length'));
    if (!response.ok || mediaType !== 'application/json' || declaredLength > WEATHER_MAX_RESPONSE_BYTES || !response.body) {
      if (response.body) { try { await response.body.cancel(); } catch { /* already closed */ } }
      throw new Error('Forecast unavailable');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal:true});
    let length = 0, json = '', done = false;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) { done = true; break; }
        length += chunk.value.byteLength;
        if (length > WEATHER_MAX_RESPONSE_BYTES) throw new Error('Forecast response exceeds limit');
        json += decoder.decode(chunk.value, {stream:true});
      }
      json += decoder.decode();
      return JSON.parse(json);
    } finally {
      if (!done) { try { await reader.cancel(); } catch { /* already closed */ } }
      reader.releaseLock();
    }
  }

  function weatherCoordinate(value, minimum, maximum) {
    if (typeof value === 'string' && !value.trim()) return null;
    const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
    return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
  }

  function validateWeatherForecast(payload, now = Date.now()) {
    if (!payload || String(payload.cod) !== '200' || !Array.isArray(payload.list) ||
        payload.list.length < 1 || payload.list.length > WEATHER_MAX_INTERVALS) {
      throw new Error('Invalid forecast response');
    }
    let previous = 0;
    return payload.list.map(item => {
      // The documented 5-day endpoint returns 3-hour UTC forecast intervals.
      const ms = item?.dt * 1000;
      const temp = item?.main?.temp, humidity = item?.main?.humidity, wind = item?.wind?.speed;
      if (!Number.isSafeInteger(item?.dt) || ms <= previous || ms < now - 10800000 || ms > now + 6 * 86400000 ||
          !Number.isFinite(temp) || temp < -100 || temp > 100 ||
          !Number.isFinite(humidity) || humidity < 0 || humidity > 100 ||
          !Number.isFinite(wind) || wind < 0 || wind > 200) {
        throw new Error('Invalid forecast interval');
      }
      const rainMm = item.rain === undefined ? null : item.rain?.['3h'];
      if (rainMm !== null && (!Number.isFinite(rainMm) || rainMm < 0 || rainMm > 1000000)) {
        throw new Error('Invalid precipitation interval');
      }
      previous = ms;
      return { timeUtc: new Date(ms).toISOString(), tempC: temp, humidityPercent: humidity,
        rainMm3h: rainMm, windKmh: wind * 3.6 };
    });
  }

  // Original heuristic conditions, re-expressed as illustrative flags only.
  // They are not calibrated crop-specific disease or loss probabilities.
  function weatherScreeningNotes(row) {
    const notes = [];
    if (row.humidityPercent > 70 && row.tempC >= 20 && row.tempC <= 30) notes.push('Humidity >70% with 20–30°C');
    if (row.rainMm3h !== null && row.rainMm3h > 15) notes.push('Rain >15 mm / 3h');
    else if (row.rainMm3h !== null && row.rainMm3h > 8) notes.push('Rain >8 mm / 3h');
    if (row.tempC > 35 && row.humidityPercent < 30) notes.push('Temperature >35°C and humidity <30%');
    if (row.windKmh > 30) notes.push('Wind >30 km/h');
    return notes;
  }

  function initCropRiskForecast() {
    const form = doc.getElementById('weatherForecastForm');
    if (!form) return;
    const lat = doc.getElementById('forecastLatitude');
    const lon = doc.getElementById('forecastLongitude');
    const status = doc.getElementById('forecastStatus');
    const body = doc.getElementById('forecastBody');
    const info = doc.getElementById('forecastExplanation');
    const submit = doc.getElementById('fetchWeatherForecastBtn');
    const saved = doc.getElementById('useSavedForecastLocationBtn');
    const ask = doc.getElementById('requestForecastSummaryBtn');
    let generation = 0, active = null, rows = null, expiresAt = null, expiryTimer = null;

    function clearResult(message = 'No forecast loaded. Choose a location and request the configured provider.') {
      generation++;
      if (active) active.abort();
      active = null;
      rows = null;
      expiresAt = null;
      if (expiryTimer !== null) clearTimeout(expiryTimer);
      expiryTimer = null;
      body.replaceChildren();
      body.removeAttribute('tabindex');
      info.textContent = '';
      info.style.display = 'none';
      ask.hidden = true;
      ask.disabled = false;
      submit.disabled = false;
      lat.removeAttribute('aria-invalid');
      lon.removeAttribute('aria-invalid');
      status.textContent = message;
    }

    function expireSnapshot() {
      if (rows && (expiresAt === null || Date.now() >= expiresAt)) {
        clearResult('Forecast display expired. Request a fresh provider forecast; no example values substituted.');
        return true;
      }
      return false;
    }

    function cell(label, value) {
      const el = doc.createElement('div');
      const caption = doc.createElement('span');
      caption.className = 'weather-reading-label';
      caption.textContent = label;
      const data = doc.createElement('strong');
      data.textContent = value;
      el.append(caption, data);
      return el;
    }

    function renderForecast(items) {
      body.replaceChildren();
      body.setAttribute('tabindex', '0');
      for (const item of items) {
        const row = doc.createElement('article');
        row.className = 'weather-interval';
        const heading = doc.createElement('h3');
        heading.textContent = item.timeUtc.slice(0, 16).replace('T', ' ') + ' UTC';
        const readings = doc.createElement('div');
        readings.className = 'weather-readings';
        readings.append(
          cell('Temperature', item.tempC.toFixed(1) + ' °C'),
          cell('Humidity', item.humidityPercent.toFixed(0) + '%'),
          cell('Rain / 3h', item.rainMm3h === null ? 'Not reported' : item.rainMm3h.toFixed(1) + ' mm'),
          cell('Wind', item.windKmh.toFixed(1) + ' km/h')
        );
        const flags = doc.createElement('p');
        flags.className = 'weather-screening-notes';
        const notes = weatherScreeningNotes(item);
        flags.textContent = notes.length ? 'Illustrative conditions: ' + notes.join(' · ')
          : 'No listed illustrative conditions matched; not an assessment of crop risk.';
        row.append(heading, readings, flags);
        body.appendChild(row);
      }
    }

    clearResult();
    doc.addEventListener('visibilitychange', expireSnapshot);
    lat.addEventListener('input', () => clearResult());
    lon.addEventListener('input', () => clearResult());
    form.addEventListener('reset', () => clearResult());

    // Explicit local-only action: no saved location is read on startup.
    saved.addEventListener('click', () => {
      clearResult();
      let storedLat, storedLon;
      try {
        storedLat = weatherCoordinate(localStorage.getItem('farm_lat'), -90, 90);
        storedLon = weatherCoordinate(localStorage.getItem('farm_lon'), -180, 180);
      } catch { /* unavailable */ }
      if (storedLat == null || storedLon == null) {
        status.textContent = 'No valid configured location is available. Enter coordinates yourself.';
        return;
      }
      lat.value = String(storedLat);
      lon.value = String(storedLon);
      status.textContent = 'Configured coordinates loaded locally. No request sent. Review before requesting.';
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      clearResult();
      const latitude = weatherCoordinate(lat.valueAsNumber, -90, 90);
      const longitude = weatherCoordinate(lon.valueAsNumber, -180, 180);
      if (latitude == null || longitude == null) {
        if (latitude == null) lat.setAttribute('aria-invalid', 'true');
        if (longitude == null) lon.setAttribute('aria-invalid', 'true');
        status.textContent = 'Enter valid latitude (−90 to 90) and longitude (−180 to 180).';
        (latitude == null ? lat : lon).focus();
        return;
      }
      let key = '';
      try { key = (localStorage.getItem('owm_api_key') || '').trim(); } catch { /* unavailable */ }
      if (!key || key.length > 256 || /[\x00-\x1f]/.test(key)) {
        status.textContent = 'Weather provider not configured in this browser. No request sent.';
        return;
      }
      const requestGeneration = generation;
      const controller = new AbortController();
      active = controller;
      submit.disabled = true;
      status.textContent = 'Requesting configured weather provider…';
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const url = new URL(WEATHER_FORECAST_URL);
        url.search = new URLSearchParams({lat:String(latitude),lon:String(longitude),appid:key,units:'metric'});
        const response = await fetch(url, {signal:controller.signal,cache:'no-store',credentials:'omit',
          redirect:'error',referrerPolicy:'no-referrer'});
        const payload = await readWeatherPayload(response);
        const receivedAt = Date.now();
        const validated = validateWeatherForecast(payload, receivedAt);
        if (generation !== requestGeneration || controller.signal.aborted) return;
        rows = validated;
        expiresAt = Math.min(receivedAt + WEATHER_DISPLAY_TTL_MS, Date.parse(rows[0].timeUtc) + 10800000);
        if (expireSnapshot()) return;
        expiryTimer = setTimeout(() => {
          if (generation === requestGeneration) clearResult('Forecast display expired. Request a fresh provider forecast; no example values substituted.');
        }, expiresAt - receivedAt);
        renderForecast(rows);
        status.textContent = 'OpenWeather provider forecast: ' + rows.length + ' returned intervals (UTC). Retrieved in this browser at ' + new Date(receivedAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC; provider issuance time not supplied. Display expires within 30 minutes. Not field observations or a disease forecast.';
        ask.hidden = false;
      } catch {
        if (generation !== requestGeneration) return;
        rows = null;
        body.replaceChildren();
        body.removeAttribute('tabindex');
        status.textContent = 'Forecast unavailable. No example values were substituted.';
      } finally {
        clearTimeout(timeout);
        if (generation === requestGeneration) {
          active = null;
          submit.disabled = false;
          if (controller.signal.aborted && !rows) status.textContent = 'Forecast unavailable. No example values were substituted.';
        }
      }
    });

    ask.addEventListener('click', async () => {
      if (expireSnapshot() || !rows || ask.disabled) return;
      const requestGeneration = generation;
      const intervals = rows;
      ask.disabled = true;
      info.style.display = 'block';
      info.textContent = 'Requesting unverified AI weather summary…';
      try {
        const service = window.AgriShieldAI;
        if (!service || typeof service.generateRiskForecastAI !== 'function') throw new Error('AI unavailable');
        // Only validated forecast readings are sent, not coordinates, provider key or crop data.
        const response = await service.generateRiskForecastAI(intervals, null, currentLang);
        if (expireSnapshot() || generation !== requestGeneration || rows !== intervals) return;
        if (!response || typeof response.summary !== 'string' || !response.summary.trim() || response.summary.length > 3000) throw new Error('AI unavailable');
        info.textContent = 'Unverified AI weather summary (not a disease prediction or treatment instruction): ' + response.summary;
      } catch {
        if (!expireSnapshot() && generation === requestGeneration && rows === intervals) info.textContent = 'Unverified AI summary unavailable. Provider forecast remains available.';
      } finally {
        if (generation === requestGeneration && rows === intervals) ask.disabled = false;
      }
    });
  }

  /* ─── Rainfall comparison: explicitly user-entered, local and non-diagnostic ─── */
  const MAX_RAINFALL_COMPARISON_MM = 1000000;

  function calculateRainfallDeparture(observed, baseline) {
    const validObserved = Number.isFinite(observed) && observed >= 0 && observed <= MAX_RAINFALL_COMPARISON_MM;
    const validBaseline = Number.isFinite(baseline) && baseline > 0 && baseline <= MAX_RAINFALL_COMPARISON_MM;
    if (!validObserved || !validBaseline) {
      return { ok: false, validObserved, validBaseline };
    }
    const percent = ((observed - baseline) / baseline) * 100;
    if (!Number.isFinite(percent) || Math.abs(percent) > Number.MAX_SAFE_INTEGER) {
      return { ok: false, validObserved: true, validBaseline: true };
    }
    return { ok: true, percent, direction: observed === baseline ? 'equal' : observed > baseline ? 'above' : 'below' };
  }

  function formatRainfallDeparture(result) {
    if (result.direction === 'equal') return '0.0%';
    const sign = result.direction === 'above' ? '+' : '−';
    const magnitude = Math.abs(result.percent);
    // Keep tiny nonzero departures distinct from equality after rounding.
    if (magnitude < 0.1) return sign + '<0.1%';
    return sign + magnitude.toLocaleString('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  }

  function initRainfallIntelligence() {
    const form = doc.getElementById('rainfallComparisonForm');
    if (!form) return;
    const observed = doc.getElementById('rainfallObserved');
    const baseline = doc.getElementById('rainfallBaseline');
    const value = doc.getElementById('rainfallAnomaly');
    const message = doc.getElementById('rainfallAnomalyMsg');
    function clearResult() {
      observed.removeAttribute('aria-invalid');
      baseline.removeAttribute('aria-invalid');
      value.textContent = '—';
      message.textContent = 'Not assessed. Enter comparable measured values.';
    }
    clearResult();
    observed.addEventListener('input', clearResult);
    baseline.addEventListener('input', clearResult);
    form.addEventListener('reset', clearResult);
    form.addEventListener('submit', event => {
      event.preventDefault();
      clearResult();
      const result = calculateRainfallDeparture(observed.valueAsNumber, baseline.valueAsNumber);
      if (!result.ok) {
        if (!result.validObserved) observed.setAttribute('aria-invalid', 'true');
        if (!result.validBaseline) baseline.setAttribute('aria-invalid', 'true');
        message.textContent = !result.validObserved
          ? 'Enter observed rainfall between 0 and 1,000,000 mm.'
          : !result.validBaseline
          ? 'Enter a baseline greater than 0 and at most 1,000,000 mm.'
          : 'The relative departure is too large to represent reliably. Check the baseline and units.';
        if (!result.validObserved) observed.focus();
        else if (!result.validBaseline) baseline.focus();
        return;
      }
      value.textContent = formatRainfallDeparture(result);
      message.textContent = result.direction === 'equal'
        ? 'Observed rainfall equals the baseline you entered.'
        : 'Observed rainfall is ' + result.direction + ' the baseline you entered.';
      // These are user-entered values; no API, AI advisory, persistence or risk classification.
    });
  }

  /* ─── Feature 10: Enhanced Fertilizer with AI ─── */
  let _fertilizerPending = false;
  async function generateFertilizerPlan(data) {
    const fertBody = doc.getElementById('fertilizerBody');
    const fertLoading = doc.getElementById('fertilizerLoading');

    if (!AI_BASE || !fertBody || !fertLoading) return;

    // Prevent duplicate concurrent calls
    if (lastPrediction !== data || _fertilizerPending) return;
    const request = {};
    _fertilizerPending = request;

    // ── STRATEGY: Use advisory data first (no extra API call) ──
    // The advisory already includes fertilizer info. Only call the
    // separate /fertilizer-plan endpoint if advisory data is missing.
    if (lastAdvisory && lastAdvisory.fertilizer) {
      fertBody.style.display = 'flex';
      fertLoading.style.display = 'none';
      _applyFertilizerFromAdvisory(lastAdvisory);
      _fertilizerPending = false;
      return;
    }

    fertBody.style.display = 'none';
    fertLoading.style.display = 'block';

    // Safety timeout — 8s max, then show fallback
    const safetyTimer = setTimeout(() => {
      if (lastPrediction !== data || _fertilizerPending !== request) return;
      console.warn('[AgriShield] Fertilizer safety timeout reached');
      fertLoading.style.display = 'none';
      fertBody.style.display = 'flex';
      _applyFertilizerFallback();
      _fertilizerPending = false;
    }, 8000);

    try {
      const plantData = getPlantData(data.predicted_class);
      const langLabel = LANGUAGE_CONFIG[currentLang]?.label || 'English';
      let fertData = null;

      // Try the AI server endpoint (with a tight 6s timeout)
      try {
        const controller = new AbortController();
        const fetchTimeout = setTimeout(() => controller.abort(), 6000);
        const aiRes = await fetch(AI_BASE + '/fertilizer-plan', {
          method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plant: plantData.displayName,
            disease: data.predicted_class.replace(/_+/g, ' '),
            confidence: (data.confidence * 100).toFixed(1) + '%',
            soilType: plantData.soil,
            language: langLabel
          }),
          signal: controller.signal
        });
        clearTimeout(fetchTimeout);
        if (aiRes.ok) fertData = await aiRes.json();
      } catch { /* fallback below */ }

      clearTimeout(safetyTimer);
      if (lastPrediction !== data || _fertilizerPending !== request) return;
      fertLoading.style.display = 'none';
      fertBody.style.display = 'flex';

      if (fertData) {
        doc.getElementById('fertName').textContent = fertilizerNote(fertData.fertilizer_name);
        doc.getElementById('fertNPK').textContent = fertilizerNote(fertData.npk_ratio);
        doc.getElementById('fertMethod').textContent = fertilizerNote(fertData.application_method);
        doc.getElementById('fertFrequency').textContent = fertilizerNote(fertData.frequency);

        const fertRecoveryRow = doc.getElementById('fertRecoveryRow');
        const fertRecovery = doc.getElementById('fertRecoveryHelp');
        if (fertRecovery && fertData.disease_recovery_help) {
          fertRecovery.textContent = fertilizerNote(fertData.disease_recovery_help);
          fertRecovery.style.display = 'block';
          if (fertRecoveryRow) fertRecoveryRow.style.display = '';
        }
      } else {
        _applyFertilizerFallback();
      }
    } catch (err) {
      console.error('[AgriShield] Fertilizer plan failed:', err);
      clearTimeout(safetyTimer);
      if (lastPrediction !== data || _fertilizerPending !== request) return;
      fertLoading.style.display = 'none';
      fertBody.style.display = 'flex';
      _applyFertilizerFallback();
    } finally {
      if (_fertilizerPending === request) _fertilizerPending = false;
    }
  }

  function fertilizerNote(value) {
    return typeof value === 'string' && value.trim() ? 'Unverified AI suggestion: ' + value : 'Not assessed';
  }

  /** Preserve only supplied advice; never invent a nutrient ratio or schedule. */
  function _applyFertilizerFromAdvisory(advisory) {
    doc.getElementById('fertName').textContent = fertilizerNote(advisory.fertilizer);
    doc.getElementById('fertNPK').textContent = fertilizerNote(advisory.npk);
    doc.getElementById('fertMethod').textContent = fertilizerNote(advisory.method);
    doc.getElementById('fertFrequency').textContent = fertilizerNote(advisory.frequency);
  }

  function _applyFertilizerFallback() {
    _applyFertilizerFromAdvisory(lastAdvisory || {});
  }

  /* ─── Advisory Copy & Download ─── */
  doc.addEventListener('click', (e) => {
    if (e.target.closest('#copyAdvisoryBtn')) {
      const text = doc.getElementById('advisoryContent')?.innerText;
      if (text) navigator.clipboard.writeText(text).then(() => toast('Advisory copied!')).catch(() => toast('Copy failed.'));
    }
    if (e.target.closest('#downloadAdvisoryBtn')) {
      const text = doc.getElementById('advisoryContent')?.innerText;
      if (!text) return;
      const header = `AgriShield AI — Crop Disease Advisory\n${'='.repeat(40)}\nDate: ${new Date().toLocaleString()}\nModel candidate: ${lastPrediction?.predicted_class || 'Unknown'}\nModel score: ${lastPrediction ? (lastPrediction.confidence * 100).toFixed(1) + '%' : 'N/A'}\nUnverified AI advice; not a confirmed diagnosis or measured severity.\n${'='.repeat(40)}\n\n`;
      const blob = new Blob([header + text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a'); a.href = url; a.download = `agrishield-advisory-${Date.now()}.txt`;
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a); URL.revokeObjectURL(url);
      toast('Advisory downloaded!');
    }
  });

  /* ─── Risk Chart ─── */
  function initRiskChart() {
    const canvas = doc.getElementById('riskChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const disease = [0.52, 0.56, 0.61, 0.72, 0.68, 0.63, 0.59];
    const weather = [0.35, 0.39, 0.42, 0.51, 0.55, 0.49, 0.46];
    const pad = { t: 20, r: 18, b: 26, l: 28 }, w = canvas.width, h = canvas.height;
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    function my(v) { return h - pad.b - v * ch; }
    function mx(i) { return pad.l + (i / (labels.length - 1)) * cw; }
    function drawGrid() {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,0.04)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      for (let i = 0; i <= 5; i++) { const y = pad.t + (ch / 5) * i; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.font = '10px "Plus Jakarta Sans",sans-serif'; ctx.fillStyle = '#9CA3AF';
      labels.forEach((l, i) => ctx.fillText(l, mx(i) - 8, h - 10));
    }
    function drawLine(data, color) { ctx.beginPath(); data.forEach((v, i) => { i === 0 ? ctx.moveTo(mx(i), my(v)) : ctx.lineTo(mx(i), my(v)); }); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); }
    function drawArea(data, color) {
      const g = ctx.createLinearGradient(0, pad.t, 0, h - pad.b); g.addColorStop(0, color.replace('1)', '0.2)')); g.addColorStop(1, color.replace('1)', '0)'));
      ctx.beginPath(); data.forEach((v, i) => { i === 0 ? ctx.moveTo(mx(i), my(v)) : ctx.lineTo(mx(i), my(v)); }); ctx.lineTo(mx(data.length - 1), h - pad.b); ctx.lineTo(pad.l, h - pad.b); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    }
    let p = 0;
    function animate() {
      p += 0.04; const e = 1 - Math.pow(1 - Math.min(p, 1), 3);
      drawGrid(); drawArea(disease.map(v => v * e), 'rgba(239,68,68,1)'); drawLine(disease.map(v => v * e), '#EF4444'); drawLine(weather.map(v => v * e), '#F59E0B');
      if (p < 1) requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }

  /* ─── Rain Chart ─── */
  function initRainChart() {
    const select = doc.getElementById('rainSelect');
    const status = doc.getElementById('rainSeriesStatus');
    if (!select || !status) return;
    // No verified daily rainfall series/normal is connected. Never draw
    // invented measurements or imply the view selector queries a dataset.
    function renderUnavailable() {
      status.textContent = 'No verified daily rainfall series is connected for this view. Selecting a region does not change the manual comparison.';
    }
    select.addEventListener('change', renderUnavailable);
    renderUnavailable();
  }

  /* ─── Feature 2: Context-Aware Agronomy Chatbot + Feature 7: Voice Assistant ─── */
  function initChatWidget() {
    const widget = doc.getElementById('chatWidget');
    const toggle = doc.getElementById('chatToggle');
    const panel = doc.getElementById('chatPanel');
    const form = doc.getElementById('chatForm');
    const input = doc.getElementById('chatInput');
    const body = doc.getElementById('chatBody');
    const voiceBtn = doc.getElementById('voiceBtn');
    const voiceToggle = doc.getElementById('voiceToggle');
    if (!widget || !toggle || !panel || !form || !input || !body) return;

    // A transparent panel is still keyboard-focusable unless it is truly hidden.
    function setChatOpen(open, restoreFocus = false) {
      widget.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      panel.hidden = !open;
      panel.inert = !open;
      if (open) input.focus();
      else if (restoreFocus) toggle.focus({ preventScroll: true });
    }
    setChatOpen(false);
    toggle.addEventListener('click', () => setChatOpen(!widget.classList.contains('is-open'), true));
    widget.addEventListener('keydown', event => {
      if (event.key === 'Escape' && widget.classList.contains('is-open')) {
        event.preventDefault();
        event.stopPropagation();
        setChatOpen(false, true);
      }
    });

    // ── Feature 7: Voice Assistant (SpeechRecognition) ──
    let recognition = null;
    let isRecording = false;

    // Listening animation helpers
    function showListeningAnimation() {
      if (!voiceBtn) return;
      voiceBtn.classList.add('recording');
      voiceBtn.innerHTML = '<span class="listening-pulse"></span>🎤';
      // Add listening indicator above chat
      let indicator = doc.getElementById('listeningIndicator');
      if (!indicator) {
        indicator = doc.createElement('div');
        indicator.id = 'listeningIndicator';
        indicator.className = 'listening-indicator';
        indicator.innerHTML = `
          <div class="listening-waves">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
          <p>🎤 Listening...</p>
        `;
        const chatBody = doc.getElementById('chatBody');
        if (chatBody) chatBody.appendChild(indicator);
      }
      indicator.style.display = 'flex';
      // Scroll to bottom
      const chatBody = doc.getElementById('chatBody');
      if (chatBody) chatBody.scrollTop = chatBody.scrollHeight;
    }

    function hideListeningAnimation() {
      if (!voiceBtn) return;
      voiceBtn.classList.remove('recording');
      voiceBtn.textContent = '🎤';
      const indicator = doc.getElementById('listeningIndicator');
      if (indicator) indicator.style.display = 'none';
    }

    if (voiceBtn && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognition = new SpeechRecognition();
      recognition.lang = LANGUAGE_CONFIG[currentLang]?.locale || 'en-US';
      window._agriRecognition = recognition;
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        isRecording = true;
        showListeningAnimation();
        toast('Listening… Speak your question.');
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        input.value = transcript;
        toast('Voice captured. Review the text, then choose Send.');
        hideListeningAnimation();
        input.focus();
      };

      recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        hideListeningAnimation();
        if (event.error === 'not-allowed') {
          toast('Microphone access denied. Please allow mic permissions.');
        } else {
          toast('Could not recognize speech. Try again.');
        }
      };

      recognition.onend = () => {
        isRecording = false;
        hideListeningAnimation();
      };

      voiceBtn.addEventListener('click', () => {
        if (isRecording) {
          recognition.stop();
        } else {
          if (!window.confirm('Microphone recognition may use your browser’s speech provider. Capture a question, then review it before sending?')) return;
          recognition.lang = LANGUAGE_CONFIG[currentLang]?.locale || 'en-US';
          recognition.start();
        }
      });
    } else if (voiceBtn) {
      // Browser doesn't support speech recognition
      voiceBtn.title = 'Speech recognition not supported in this browser';
      voiceBtn.style.opacity = '0.4';
      voiceBtn.style.cursor = 'not-allowed';
    }

    // Voice output requires a separate explicit, origin-bound consent.
    const voiceStatus = doc.getElementById('voiceConfigStatus');
    if (voiceStatus) voiceStatus.hidden = Boolean(AI_BASE);
    if (voiceToggle) {
      const applyVoiceUi = () => {
        voiceToggle.textContent = voiceEnabled ? '🔊' : '🔇';
        voiceToggle.classList.toggle('muted', !voiceEnabled);
        voiceToggle.setAttribute('aria-pressed', String(voiceEnabled));
        voiceToggle.setAttribute('aria-label', voiceEnabled ? 'Mute voice output' : 'Enable voice output');
        voiceToggle.title = AI_BASE ? (voiceEnabled ? 'Mute voice output' : 'Enable voice output') : 'Voice output unavailable: optional AI service not configured';
        voiceToggle.disabled = !AI_BASE;
      };
      applyVoiceUi();
      voiceToggle.addEventListener('click', () => {
        if (!AI_BASE) return;
        if (voiceEnabled) {
          voiceEnabled = false;
          stopVoiceOutput();
          let revoked = false;
          try { localStorage.removeItem(VOICE_CONSENT_KEY); revoked = true; } catch { }
          try { localStorage.setItem('agrishield_voice_muted', 'true'); revoked = true; } catch { }
          if (!revoked) toast('Muted on this page. Browser storage blocked saving the change; clear this site’s stored preference before returning.');
        } else {
          if (!window.confirm('Enable voice output? Text from crop results, language announcements and AI replies will be sent to the configured AI service (' + AI_ORIGIN + ') for speech. Avoid private details. You can mute at any time.')) return;
          voiceEnabled = true;
          try {
            localStorage.setItem(VOICE_CONSENT_KEY, AI_ORIGIN);
            localStorage.setItem('agrishield_voice_muted', 'false');
          } catch { /* explicit consent still applies for this page */ }
          speakAI('Voice output enabled.', 'English');
        }
        applyVoiceUi();
      });
    }

    // ── Chat Submit Handler ──
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;

      appendMsg(val, 'user', body);
      input.value = '';

      if (!AI_BASE) {
        appendMsg('Optional AI service is not configured. No message was sent to a provider.', 'ai', body);
        return;
      }
      // If we have a prediction, use the explicitly configured AI service.
      if (lastPrediction) {
        appendMsg('Thinking…', 'ai-loading', body);

        try {
          const plantData = getPlantData(lastPrediction.predicted_class);
          const context = {
            plant: plantData.displayName,
            disease: lastPrediction.predicted_class.replace(/_+/g, ' '),
            confidence: (lastPrediction.confidence * 100).toFixed(1) + '%',
            environment: plantData.referenceAvailable ? `General reference only, not measured: Sunlight ${plantData.sunlight}, Soil ${plantData.soil}, pH ${plantData.ph}, Temp ${plantData.temp}, Water ${plantData.water}` : 'No crop reference or measured environment available'
          };

          const { response } = await callChatAI({
            message: val,
            context,
            language: LANGUAGE_CONFIG[currentLang]?.label || 'English'
          });

          const loadingMsg = body.querySelector('.chat-message-loading');
          if (loadingMsg) loadingMsg.remove();

          const text = (response && response.trim()) || "I'm having trouble processing that. Please try rephrasing your question.";
          appendMsg(text, 'ai', body);
        } catch (err) {
          console.error('Chat AI error:', err);
          const loadingMsg = body.querySelector('.chat-message-loading');
          if (loadingMsg) loadingMsg.remove();
          appendMsg("I'm sorry, I couldn't process that right now. Please try again.", 'ai', body);
        }
      } else {
        // No prediction yet
        setTimeout(() => {
          appendMsg("Upload a crop image first so I can provide disease-specific guidance! I'll analyze results and answer your questions with AI-powered recommendations.", 'ai', body);
        }, 500);
      }
    });
  }

  function appendMsg(text, type, container) {
    const div = doc.createElement('div');
    if (type === 'ai-loading') {
      div.className = 'chat-message chat-message-ai chat-message-loading';
      div.innerHTML = '<em>Thinking…</em>';
    } else {
      div.className = 'chat-message ' + (type === 'user' ? 'chat-message-user' : 'chat-message-ai');
      div.textContent = text;
      if (type === 'ai' && text && voiceEnabled) {
        // The configured service receives speech only while voice consent is enabled.
        const label = LANGUAGE_CONFIG[currentLang]?.label || 'English';
        speakAI(text, label);
      }
    }
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }

  // Auxiliary voice controls reuse the consent-gated speech implementation.
  window.AgriShieldVoice = {
    isEnabled: () => voiceEnabled && Boolean(AI_BASE),
    speak: (text, language) => speakAI(text, LANGUAGE_CONFIG[language]?.label || language),
    stop: stopVoiceOutput,
  };

  function updateChatContext(data) {
    const chatContext = doc.getElementById('chatContext');
    if (chatContext) {
      chatContext.textContent = data ? `Context: model candidate ${data.predicted_class.replace(/_+/g, ' ')} (${(data.confidence * 100).toFixed(1)}% score, unconfirmed)` : 'Context: No confirmed crop identification';
    }
  }

  /* ═══════ INIT ═══════ */
  doc.addEventListener('DOMContentLoaded', () => {
    initNavbar();
    initSidebar();
    initLanguage();
    initStickyCta();
    initCounters();
    initReveal();
    initParticles();
    initMiniGauge();
    initMiniRainChart();
    initCtaForm();
    initYear();
    initDashboard();
  });
})();
