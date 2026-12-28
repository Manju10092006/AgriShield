/* ═══════════════════════════════════════════════════════════════════
   AgriShield AI — Voice Assistant Pipeline
   Explicit pipeline: voice capture → review → Send → consent-gated speech
   ═══════════════════════════════════════════════════════════════════ */

(function () {
    'use strict';

    // ── Language Code Mapping ─────────────────────────────────────────
    const VOICE_LOCALE_MAP = {
        en: 'en-IN', hi: 'hi-IN', te: 'te-IN', ta: 'ta-IN',
        kn: 'kn-IN', ml: 'ml-IN', mr: 'mr-IN', gu: 'gu-IN',
        pa: 'pa-IN', bn: 'bn-IN', or: 'or-IN', ur: 'ur-PK',
        es: 'es-ES', fr: 'fr-FR', de: 'de-DE',
        ja: 'ja-JP', zh: 'zh-CN', ar: 'ar-SA'
    };

    /**
     * Create a Voice Assistant instance
     * Captures a transcript; the caller must explicitly submit the reviewed text.
     *
     * @param {Object} options
     * @param {string} [options.language='en'] - Language code
     * @param {Object} [options.context] - Detection context {crop, disease, confidence}
     * @param {Function} [options.onTranscript] - Called with recognized text
     * @param {Function} [options.onResponse] - Called with AI response text
     * @param {Function} [options.onError] - Called with error message
     * @param {Function} [options.onStateChange] - Called with state updates
     * @returns {Object} Voice assistant controller
     */
    function createVoiceAssistant(options) {
        options = options || {};

        let isListening = false;
        let isSpeaking = false;
        let isProcessing = false;
        let currentRecognition = null;
        const chatHistory = [];

        function getLocale() {
            return VOICE_LOCALE_MAP[options.language || 'en'] || 'en-IN';
        }

        function notifyState() {
            if (options.onStateChange) {
                options.onStateChange({
                    isListening: isListening,
                    isSpeaking: isSpeaking,
                    isProcessing: isProcessing
                });
            }
        }

        /**
         * Speak through the shared, consent-gated configured service.
         */
        async function speak(text) {
            if (!text || !text.trim() || !window.AgriShieldVoice?.isEnabled()) return false;
            isSpeaking = true;
            notifyState();
            try { return await window.AgriShieldVoice.speak(text, options.language || 'en'); }
            finally { isSpeaking = false; notifyState(); }
        }

        // The consumer must explicitly invoke this after reviewing the transcript.
        async function sendQuestion(spokenText) {
            const question = typeof spokenText === 'string' ? spokenText.trim() : '';
            if (!question || isProcessing) return;
            if (!window.resolveAgriShieldAiBase?.() || !window.ChatbotService?.sendChatMessage) {
                if (options.onError) options.onError('Optional AI service not configured.');
                return;
            }
            isProcessing = true;
            notifyState();
            try {
                const languages = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil',
                    kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', gu: 'Gujarati',
                    pa: 'Punjabi', bn: 'Bengali', or: 'Odia', ur: 'Urdu',
                    es: 'Spanish', fr: 'French', de: 'German', ja: 'Japanese', zh: 'Chinese', ar: 'Arabic' };
                const response = await window.ChatbotService.sendChatMessage(question,
                    options.context || {}, languages[options.language || 'en'] || 'English');
                chatHistory.push({ role: 'user', content: question }, { role: 'assistant', content: response });
                if (options.onResponse) options.onResponse(response);
                await speak(response);
                return response;
            } catch {
                if (options.onError) options.onError('Configured AI service unavailable.');
            } finally { isProcessing = false; notifyState(); }
        }

        /**
         * Start listening for voice input
         */
        function startListening() {
            const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

            if (!SR) {
                if (options.onError) {
                    options.onError('Speech recognition not supported in this browser.');
                }
                return;
            }

            if (!window.confirm('Microphone recognition may use your browser’s speech provider. Capture a question, then review before sending?')) return;
            // Stop any ongoing speech
            stopSpeaking();

            const recognition = new SR();
            recognition.lang = getLocale();
            recognition.continuous = false;
            recognition.interimResults = false;
            currentRecognition = recognition;

            recognition.onstart = () => {
                isListening = true;
                notifyState();
                console.log('[VoiceAssistant] 🎤 Listening...');
            };

            recognition.onend = () => {
                isListening = false;
                notifyState();
            };

            recognition.onresult = event => {
                const spokenText = event.results[0][0].transcript;
                if (options.onTranscript) options.onTranscript(spokenText);
                isListening = false;
                notifyState();
                // No automatic submission, provider switch, or transcript logging.
            };

            recognition.onerror = (event) => {
                isListening = false;
                notifyState();
                console.error('[VoiceAssistant] Recognition error:', event.error);

                if (options.onError) {
                    if (event.error === 'not-allowed') {
                        options.onError('Microphone access denied. Please allow mic permissions.');
                    } else if (event.error === 'no-speech') {
                        options.onError('No speech detected. Please try again.');
                    } else {
                        options.onError('Speech recognition error: ' + event.error);
                    }
                }
            };

            recognition.start();
        }

        /**
         * Stop listening
         */
        function stopListening() {
            if (currentRecognition) {
                currentRecognition.stop();
                currentRecognition = null;
            }
            isListening = false;
            notifyState();
        }

        /**
         * Stop speaking
         */
        function stopSpeaking() {
            window.AgriShieldVoice?.stop();
            isSpeaking = false;
            notifyState();
        }

        /**
         * Stop everything
         */
        function stop() {
            stopListening();
            stopSpeaking();
        }

        /**
         * Update language
         */
        function setLanguage(langCode) {
            options.language = langCode;
            if (currentRecognition) {
                currentRecognition.lang = getLocale();
            }
        }

        /**
         * Update context
         */
        function setContext(newContext) {
            options.context = newContext;
        }

        /**
         * Get current state
         */
        function getState() {
            return {
                isListening: isListening,
                isSpeaking: isSpeaking,
                isProcessing: isProcessing,
                isSupported: !!(window.SpeechRecognition || window.webkitSpeechRecognition)
            };
        }

        return {
            startListening: startListening,
            sendQuestion: sendQuestion,
            stopListening: stopListening,
            stopSpeaking: stopSpeaking,
            stop: stop,
            speak: speak,
            setLanguage: setLanguage,
            setContext: setContext,
            getState: getState,
            getChatHistory: () => [...chatHistory]
        };
    }

    // ── Expose to global scope ────────────────────────────────────────
    window.VoiceAssistant = {
        create: createVoiceAssistant,
        isSupported: !!(window.SpeechRecognition || window.webkitSpeechRecognition)
    };

    console.log('[VoiceAssistant] 🎤 Voice Assistant Pipeline loaded');
})();
