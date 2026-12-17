/* ================================================================
   AgriShield AI — Dashboard Application Logic
   Pure Vanilla JS · No frameworks · Production ready
   ================================================================ */

(function () {
  'use strict';

  // ── Config ──────────────────────────────────────────────────
  const API_BASE = window.AGRISHIELD_PUBLIC_API_ORIGIN || 'http://127.0.0.1:8000';
  const PREDICT_URL = `${API_BASE}/predict`;
  const HEALTH_URL = `${API_BASE}/health`;
  const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

  // ── State ───────────────────────────────────────────────────
  let selectedFile = null;
  let isAnalyzing = false;

  // ── DOM References ──────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const sidebar = $('#sidebar');
  const sidebarOverlay = $('#sidebarOverlay');
  const sidebarClose = $('#sidebarClose');
  const hamburgerBtn = $('#hamburgerBtn');
  const uploadZone = $('#uploadZone');
  const photoFeedback = $('#photoFeedback');
  const fileInput = $('#fileInput');
  const previewArea = $('#previewArea');
  const previewImage = $('#previewImage');
  const fileName = $('#fileName');
  const fileSize = $('#fileSize');
  const analyzeBtn = $('#analyzeBtn');
  const clearBtn = $('#clearBtn');
  const progressArea = $('#progressArea');
  const errorCard = $('#errorCard');
  const errorDesc = $('#errorDesc');
  const errorRetry = $('#errorRetry');
  const resultCard = $('#resultCard');
  const riskBadge = $('#riskBadge');
  const riskLabel = $('#riskLabel');
  const gaugeArc = $('#gaugeArc');
  const gaugeValue = $('#gaugeValue');
  const diseaseName = $('#diseaseName');
  const top3List = $('#top3List');
  const healthBadge = $('#healthBadge');

  // ── Utility Functions ───────────────────────────────────────

  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function toast(msg) {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function debounce(fn, ms) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  // ── Compress Image Before Upload ────────────────────────────
  function compressImage(file, maxWidth = 1024) {
    return new Promise((resolve, reject) => {
      // If file is small enough, skip compression
      if (file.size < 500 * 1024) {
        resolve(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error("Unreadable image"));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;

          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }

          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);

          canvas.toBlob(
            (blob) => {
              if (!blob) { reject(new Error("Image could not be prepared")); return; }
              const compressed = new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
                type: 'image/jpeg',
                lastModified: Date.now(),
              });
              resolve(compressed);
            },
            'image/jpeg',
            0.85
          );
        };
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error('Unreadable image'));
    reader.readAsDataURL(file);
    });
  }

  // ── Health Check ────────────────────────────────────────────
  async function checkHealth() {
    try {
      const res = await fetch(HEALTH_URL, { method: 'GET', signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        healthBadge.classList.remove('offline');
        healthBadge.querySelector('span:last-child').textContent = 'System Online';
      } else {
        throw new Error('unhealthy');
      }
    } catch {
      healthBadge.classList.add('offline');
      healthBadge.querySelector('span:last-child').textContent = 'System Offline';
    }
  }

  // ── Sidebar ─────────────────────────────────────────────────
  function openSidebar() {
    sidebar.classList.add('open');
    sidebarOverlay.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarOverlay.classList.remove('active');
    document.body.style.overflow = '';
  }

  hamburgerBtn.addEventListener('click', openSidebar);
  sidebarClose.addEventListener('click', closeSidebar);
  sidebarOverlay.addEventListener('click', closeSidebar);

  // ── File Selection & Drag-Drop ──────────────────────────────
  uploadZone.addEventListener('click', () => fileInput.click());

  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('drag-over');
  });

  uploadZone.addEventListener('dragleave', () => {
    uploadZone.classList.remove('drag-over');
  });

  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('drag-over');
    const files = e.dataTransfer.files;
    if (files.length > 0) handleFile(files[0]);
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) handleFile(fileInput.files[0]);
  });

  function handleFile(file) {
    photoFeedback.textContent = '';
    fileInput.value = '';
    // Validate type
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
      photoFeedback.textContent = 'That file is not supported. Choose a JPG or PNG image.';
      return;
    }

    // Validate size
    if (file.size > MAX_FILE_SIZE) {
      photoFeedback.textContent = 'That image exceeds 10 MB. Choose a smaller JPG or PNG.';
      return;
    }


    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => {
      selectedFile = file;
      previewImage.src = e.target.result;
      fileName.textContent = file.name;
      fileSize.textContent = formatBytes(file.size);
      show(previewArea);
      hide(uploadZone);
      analyzeBtn.disabled = false;
      analyzeBtn.focus();
      photoFeedback.textContent = 'Photo ready to analyze.';

      // Reset previous results
      hide(resultCard);
      hide(errorCard);
    };
    reader.onerror = () => {
      photoFeedback.textContent = 'Could not read that image. Choose another photo.';
    };
    reader.readAsDataURL(file);
  }

  // ── Clear ───────────────────────────────────────────────────
  clearBtn.addEventListener('click', resetUpload);

  function resetUpload() {
    selectedFile = null;
    fileInput.value = '';
    previewImage.src = '';
    hide(previewArea);
    hide(progressArea);
    hide(resultCard);
    hide(errorCard);
    show(uploadZone);
    photoFeedback.textContent = 'Photo cleared.';
    uploadZone.focus();
    analyzeBtn.disabled = true;
    isAnalyzing = false;
  }

  const handleAnalyze = debounce(async () => {
    if (!selectedFile || isAnalyzing) return;
    isAnalyzing = true;
    analyzeBtn.disabled = true;
    hide(previewArea);
    hide(errorCard);
    hide(resultCard);
    show(progressArea);
    photoFeedback.textContent = 'Analysis requested. Waiting for the model.';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const formData = new FormData();
      formData.append('file', await compressImage(selectedFile));
      const response = await fetch(PREDICT_URL, {
        method: 'POST', body: formData, signal: controller.signal,
      });
      if (response.status === 400 || response.status === 415 || response.status === 422) {
        showError('The model did not accept this photo. Choose a clear JPG or PNG and try again.');
        return;
      }
      if (!response.ok) {
        showError('The prediction service is unavailable. Your photo is still selected; try again.');
        return;
      }
      const data = await response.json();
      if (typeof data?.predicted_class !== 'string' || !data.predicted_class.trim() || !validScore(data.confidence)) {
        showError('The service did not return a usable model result. Try again.');
        return;
      }
      displayResult(data);
    } catch {
      showError('No model result was received. Check the service connection and try again.');
    } finally {
      clearTimeout(timeout);
      isAnalyzing = false;
      analyzeBtn.disabled = !selectedFile;
      hide(progressArea);
      show(previewArea);
    }
  }, 500);

  analyzeBtn.addEventListener('click', handleAnalyze);

  function validScore(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
  }

  function displayResult({ predicted_class, confidence, top_3_predictions }) {
    const lowScore = confidence < 0.60;
    diseaseName.textContent = predicted_class.replace(/_/g, ' ');
    const arcLength = 251.3;
    gaugeArc.setAttribute('stroke-dasharray', `${confidence * arcLength} ${arcLength}`);
    gaugeValue.textContent = (confidence * 100).toFixed(1) + '%';
    riskBadge.className = 'risk-badge ' + (lowScore ? 'moderate' : 'low');
    riskLabel.textContent = lowScore ? 'Uncertain model result' : 'Model result · unconfirmed';
    $('#resultExplanation').textContent = lowScore
      ? 'The model gave this label a low score. Retake the photo in even light, include the full leaf, and compare with another affected plant.'
      : 'This label is a suggestion from the image model, not a confirmed diagnosis. Compare it with other observations before deciding what to do.';
    top3List.replaceChildren();
    const candidates = Array.isArray(top_3_predictions) ? top_3_predictions.filter(
      item => typeof item?.class === 'string' && validScore(item.confidence)
    ).slice(0, 3) : [];
    for (const [index, item] of candidates.entries()) {
      const row = document.createElement('div');
      row.className = 'top3-item';
      for (const [kind, value] of [['rank', index + 1], ['class', item.class.replace(/_/g, ' ')], ['conf', (item.confidence * 100).toFixed(1) + '%']]) {
        const part = document.createElement('span');
        part.className = 'top3-' + kind;
        part.textContent = value;
        row.append(part);
      }
      top3List.append(row);
    }
    if (!candidates.length) top3List.textContent = 'No alternative scores were returned.';
    show(resultCard);
    photoFeedback.textContent = riskLabel.textContent;
    resultCard.focus();
  }

  function showError(message) {
    errorDesc.textContent = message;
    show(errorCard);
    photoFeedback.textContent = 'Analysis did not complete.';
    errorRetry.focus();
  }

  errorRetry.addEventListener('click', () => {
    if (selectedFile) handleAnalyze();
  });

  // ── Init ────────────────────────────────────────────────────
  checkHealth();
  setInterval(checkHealth, 30000); // Recheck every 30s

})();
