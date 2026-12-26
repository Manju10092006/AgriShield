(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const origin = window.resolveAgriShieldApiOrigin?.() || null;
  const max = 10 * 1024 * 1024;
  const feedback = $('photo-feedback');
  const analyze = $('analyze');
  const status = $('api-status');
  const results = $('predictions');
  const items = { primary: null, compare: null };
  const revisions = { primary: 0, compare: 0 };
  let activeRequest = null;
  let examinationDate = null;
  const dateKey = 'agrishield.examination-dates.v1';
  const saveDate = $('save-exam-date');
  const historyStatus = $('exam-history-status');

  function dates() {
    const value = JSON.parse(localStorage.getItem(dateKey) ?? '[]');
    if (!Array.isArray(value)) throw new Error('Invalid dates');
    return [...new Set(value.filter(item => typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item)))]
      .sort().reverse().slice(0, 14);
  }

  function showDates(message) {
    const list = $('exam-dates');
    list.replaceChildren();
    try {
      const saved = dates();
      for (const date of saved) {
        const row = document.createElement('li');
        const time = document.createElement('time');
        time.dateTime = time.textContent = date;
        row.append(time);
        list.append(row);
      }
      historyStatus.textContent = message || (saved.length ? 'Up to 14 recent dates are kept.' : 'No dates saved.');
    } catch {
      historyStatus.textContent = message || 'Saved dates could not be read on this browser.';
    }
  }

  saveDate.onclick = () => {
    if (!examinationDate) return;
    try {
      const saved = [...new Set([examinationDate, ...dates()])].sort().reverse().slice(0, 14);
      localStorage.setItem(dateKey, JSON.stringify(saved));
      showDates('Examination date saved on this browser.');
    } catch {
      showDates('Could not save the date on this browser.');
    }
  };

  $('clear-exam-dates').onclick = () => {
    if (!window.confirm('Clear all saved examination dates from this browser?')) return;
    try {
      localStorage.removeItem(dateKey);
      showDates('Saved examination dates cleared.');
    } catch {
      showDates('Could not clear saved dates on this browser.');
    }
  };
  window.addEventListener('storage', event => {
    if (event.key === dateKey || event.key === null) showDates();
  });
  showDates();

  function readout(title, detail) {
    examinationDate = null;
    saveDate.disabled = true;
    $('result-title').textContent = title;
    $('result-detail').textContent = detail;
    results.replaceChildren();
    results.hidden = true;
  }

  function showPhotos() {
    const primary = Boolean(items.primary);
    $('empty').hidden = primary;
    $('views').hidden = !primary;
    $('compare-view').hidden = !items.compare;
    for (const id of ['clear', 'compare', 'zoom']) $(id).hidden = !primary;
    $('choose').textContent = primary ? 'Replace photo' : 'Choose photo';
    $('compare').textContent = items.compare ? 'Replace comparison' : 'Compare photo';
    $('dimensions').textContent = primary ? `${items.primary.width} × ${items.primary.height} px` : '';
    analyze.disabled = !origin || !primary || !!activeRequest;
  }

  function clearImage(key) {
    ++revisions[key];
    if (items[key]) URL.revokeObjectURL(items[key].url);
    items[key] = null;
    $(key + '-img').removeAttribute('src');
  }

  function abortAnalysis() {
    if (activeRequest) activeRequest.abort();
    activeRequest = null;
    analyze.firstChild.textContent = 'Analyze crop photo ';
  }

  async function select(file, key) {
    if (!file) return;
    const version = ++revisions[key];
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) {
      feedback.textContent = 'Unsupported file type. Choose a JPG or PNG image.';
      return;
    }
    if (file.size > max) {
      feedback.textContent = 'That file exceeds 10 MB. Choose a smaller image.';
      return;
    }
    const url = URL.createObjectURL(file);
    const preview = new Image();
    preview.src = url;
    try {
      await preview.decode();
      if (version !== revisions[key]) return URL.revokeObjectURL(url);
      if (preview.naturalWidth * preview.naturalHeight > 20_000_000) {
        URL.revokeObjectURL(url);
        feedback.textContent = 'That image exceeds 20 megapixels. Choose a smaller photo.';
        return;
      }
      clearImage(key);
      items[key] = { file, url, width: preview.naturalWidth, height: preview.naturalHeight };
      $(key + '-img').src = url;
      if (key === 'primary') {
        abortAnalysis();
        readout('Photo ready', origin ? 'Check the photo in the image bench. The model will classify the whole image.' : 'Inspect the photo locally. Analysis is unavailable because the prediction API is not configured.');
      }
      showPhotos();
      feedback.textContent = key === 'primary' ? 'Primary photo loaded. Check focus and framing before analysis.' : 'Comparison loaded. Only the primary photo will be analyzed.';
    } catch {
      URL.revokeObjectURL(url);
      if (version === revisions[key]) feedback.textContent = 'Could not read that image. Choose another photo.';
    }
  }

  for (const [button, input, key] of [['choose', 'photo-file', 'primary'], ['compare', 'compare-file', 'compare']]) {
    $(button).onclick = () => $(input).click();
    $(input).onchange = event => {
      select(event.target.files[0], key);
      event.target.value = '';
    };
  }
  $('dropzone').addEventListener('dragover', event => { event.preventDefault(); $('dropzone').classList.add('drag'); });
  $('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('drag'));
  $('dropzone').addEventListener('drop', event => {
    event.preventDefault();
    $('dropzone').classList.remove('drag');
    select(event.dataTransfer.files[0], 'primary');
  });
  $('zoom').onclick = () => {
    const zoomed = $('views').classList.toggle('zoomed');
    $('zoom').setAttribute('aria-pressed', String(zoomed));
    $('zoom').textContent = zoomed ? 'Fit photos' : 'Zoom photos';
  };
  $('clear').onclick = () => {
    abortAnalysis();
    clearImage('primary');
    clearImage('compare');
    $('views').classList.remove('zoomed');
    $('zoom').setAttribute('aria-pressed', 'false');
    $('zoom').textContent = 'Zoom photos';
    showPhotos();
    readout('Awaiting a photo', 'Use a clear, well-lit photo of one leaf. Check that it fills most of the frame and is in focus before you submit.');
    feedback.textContent = 'Images cleared.';
    $('choose').focus();
  };

  const score = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
  const name = value => value.replace(/[_\s]+/g, ' ').trim();
  const validName = value => typeof value === 'string' && value.length <= 200 && Boolean(name(value));
  function rankedResult(data) {
    if (!validName(data?.predicted_class) || !score(data.confidence)) return null;
    const supplied = data.top_3_predictions;
    if (!Object.hasOwn(data, 'top_3_predictions')) {
      return [{ class: data.predicted_class, confidence: data.confidence }];
    }
    if (!Array.isArray(supplied) || supplied.length < 1 || supplied.length > 3) return null;
    const names = new Set();
    let mass = 0;
    for (const [index, item] of supplied.entries()) {
      if (!validName(item?.class) || !score(item.confidence)) return null;
      const label = name(item.class);
      if (names.has(label) || (index && item.confidence > supplied[index - 1].confidence)) return null;
      names.add(label);
      mass += item.confidence;
    }
    // Partial ranked mass cannot exceed the backend full-distribution tolerance
    // (np.isclose(sum, 1, atol=1e-4), default rtol 1e-5).
    if (mass > 1.00011 + 1e-12 || supplied[0].class !== data.predicted_class ||
        supplied[0].confidence !== data.confidence) return null;
    return supplied;
  }

  function display(data) {
    const ranked = rankedResult(data);
    if (!ranked) {
      readout('Result unavailable', 'The service did not return a usable model result. Try again.');
      return;
    }
    const uncertain = data.confidence < 0.60;
    readout(uncertain ? 'Inconclusive result' : name(data.predicted_class), uncertain
      ? 'The leading score is below the workspace’s 60% review threshold. Try a clearer image or seek advice before acting. This threshold is not a validated accuracy measure.'
      : 'The model ranks this class highest. Model scores are not calibrated probabilities, disease severity, or future risk.');
    for (const item of ranked) {
      const row = document.createElement('li');
      row.append(document.createTextNode(name(item.class)));
      const value = document.createElement('span');
      value.textContent = (item.confidence * 100).toFixed(1) + '% score';
      row.append(value);
      results.append(row);
    }
    results.hidden = false;
    const now = new Date();
    const localPart = number => String(number).padStart(2, '0');
    examinationDate = `${now.getFullYear()}-${localPart(now.getMonth() + 1)}-${localPart(now.getDate())}`;
    saveDate.disabled = false;
  }
  analyze.onclick = async () => {
    if (!origin || !items.primary || activeRequest) return;
    const request = new AbortController();
    activeRequest = request;
    const timer = setTimeout(() => request.abort(), 30000);
    const form = new FormData();
    form.append('file', items.primary.file);
    showPhotos();
    analyze.firstChild.textContent = 'Analyzing photo… ';
    readout('Analysis in progress', 'Waiting for the prediction service. You can clear the photo to cancel.');
    try {
      const response = await fetch(origin + '/predict', { method: 'POST', body: form, signal: request.signal });
      if (request !== activeRequest) return;
      if ([400, 413, 415, 422].includes(response.status)) {
        readout('Photo not accepted', 'This photo could not be analyzed. Try a smaller, clearer JPG or PNG.');
      } else if (!response.ok) {
        let busy = false;
        // A generic 503 (including one from a proxy) is not a prediction-capacity response.
        if (response.status === 503 && /^[1-9]\d*$/.test(response.headers.get('Retry-After') || '')) {
          const error = await response.json().catch(() => null);
          busy = error?.detail === 'Crop prediction busy. Please retry.';
        }
        if (request !== activeRequest) return;
        if (busy) {
          readout('Prediction service busy', 'Another scan is in progress. Your photo is still selected; wait a moment, then try again.');
        } else {
          readout('Prediction unavailable', 'The service could not analyze this photo. Your photo is still selected; try again later.');
        }
      } else {
        let data;
        try {
          data = await response.json();
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          // A successful HTTP response can still contain an unreadable result.
          // Use the same recovery state as a response with an unusable schema.
        }
        if (request !== activeRequest) return;
        display(data);
      }
    } catch {
      if (request !== activeRequest) return;
      readout('No result received', 'Check your connection and try again. Your photo is still selected.');
    } finally {
      clearTimeout(timer);
      if (request === activeRequest) {
        abortAnalysis();
        showPhotos();
        $('result-title').focus();
      }
    }
  };
  async function health() {
    if (!origin) { status.textContent = 'API NOT CONFIGURED · LOCAL PHOTO INSPECTION ONLY'; return; }
    try {
      const response = await fetch(origin + '/health', { signal: AbortSignal.timeout(5000) });
      status.textContent = response.ok ? 'API REACHABLE · MODEL NOT VERIFIED' : 'API UNAVAILABLE';
    } catch {
      status.textContent = navigator.onLine ? 'API UNREACHABLE' : 'OFFLINE · LOCAL PHOTO INSPECTION ONLY';
    }
  }
  window.addEventListener('online', health);
  window.addEventListener('offline', () => { status.textContent = 'OFFLINE · LOCAL PHOTO INSPECTION ONLY'; });
  health();
})();
