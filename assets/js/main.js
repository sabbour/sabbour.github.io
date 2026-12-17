// This file contains JavaScript for interactive elements of the blog, such as navigation or dynamic content loading.

document.addEventListener('DOMContentLoaded', function() {
    // Smooth scrolling for internal links
    const links = document.querySelectorAll('a[href^="#"]');
    for (const link of links) {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            const targetId = this.getAttribute('href');
            const targetElement = document.querySelector(targetId);
            if (targetElement) {
                targetElement.scrollIntoView({ behavior: 'smooth' });
            }
        });
    }

    // Mobile navigation toggle
    const navToggle = document.querySelector('.nav-toggle');
    const navMenu = document.querySelector('.nav-menu');
    if (navToggle) {
        navToggle.addEventListener('click', function() {
            navMenu.classList.toggle('active');
        });
    }

    // Preset comparison carousels with synchronized A/B audio
    const carousels = document.querySelectorAll('.preset-carousel');
    carousels.forEach(function(carousel) {
        const track = carousel.querySelector('.preset-carousel__track');
        const slides = Array.from(carousel.querySelectorAll('.preset-carousel__slide'));
        const tabs = Array.from(carousel.querySelectorAll('.preset-carousel__tab'));
        const prevBtn = carousel.querySelector('[data-carousel-prev]');
        const nextBtn = carousel.querySelector('[data-carousel-next]');
        const counter = carousel.querySelector('.preset-carousel__counter');
        let index = 0;

        function pauseAllAudio() {
            carousel.querySelectorAll('audio').forEach(function(audio) {
                audio.pause();
            });
            carousel.querySelectorAll('.ab-player').forEach(function(player) {
                setPlayVisual(player, false);
            });
        }

        function setPlayVisual(player, playing) {
            const btn = player.querySelector('.ab-player__play');
            if (!btn) return;
            btn.setAttribute('aria-label', playing ? 'Pause audio' : 'Play audio');
            const playIcon = btn.querySelector('[data-icon-play]');
            const pauseIcon = btn.querySelector('[data-icon-pause]');
            if (playIcon && pauseIcon) {
                playIcon.style.display = playing ? 'none' : 'block';
                pauseIcon.style.display = playing ? 'block' : 'none';
            }
        }

        function goTo(nextIndex) {
            if (nextIndex < 0 || nextIndex >= slides.length) return;
            pauseAllAudio();
            index = nextIndex;
            track.style.transform = 'translateX(' + (-index * 100) + '%)';
            tabs.forEach(function(tab, i) {
                tab.setAttribute('aria-selected', i === index ? 'true' : 'false');
            });
            slides.forEach(function(slide, i) {
                slide.setAttribute('aria-hidden', i === index ? 'false' : 'true');
            });
            if (counter) counter.textContent = (index + 1) + ' / ' + slides.length;
            if (prevBtn) prevBtn.disabled = index === 0;
            if (nextBtn) nextBtn.disabled = index === slides.length - 1;
        }

        tabs.forEach(function(tab, i) {
            tab.addEventListener('click', function() { goTo(i); });
        });
        if (prevBtn) prevBtn.addEventListener('click', function() { goTo(index - 1); });
        if (nextBtn) nextBtn.addEventListener('click', function() { goTo(index + 1); });

        carousel.addEventListener('keydown', function(e) {
            if (e.key === 'ArrowLeft') { goTo(index - 1); }
            if (e.key === 'ArrowRight') { goTo(index + 1); }
        });

        // Synchronized A/B (and A/B/C) audio players inside each slide
        carousel.querySelectorAll('.ab-player').forEach(function(player) {
            const audioMap = {};
            const allAudios = Array.from(player.querySelectorAll('audio[data-engine]'));
            allAudios.forEach(function(a) {
                audioMap[a.getAttribute('data-engine')] = a;
            });
            const playBtn = player.querySelector('.ab-player__play');
            const sourceBtns = Array.from(player.querySelectorAll('.ab-player__source'));
            const scrub = player.querySelector('.ab-player__scrub');
            const fill = player.querySelector('.ab-player__fill');
            const timeEl = player.querySelector('.ab-player__time');
            let activeEngine = player.getAttribute('data-active') || 'equator2';

            function activeAudio() {
                return audioMap[activeEngine] || allAudios[0];
            }

            function fmt(sec) {
                if (!isFinite(sec)) return '0:00';
                const m = Math.floor(sec / 60);
                const s = Math.floor(sec % 60);
                return m + ':' + (s < 10 ? '0' : '') + s;
            }

            function syncProgress() {
                const a = activeAudio();
                if (!a) return;
                const dur = a.duration || 0;
                const pct = dur > 0 ? Math.min(100, (a.currentTime / dur) * 100) : 0;
                if (fill) fill.style.width = pct.toFixed(1) + '%';
                if (timeEl) timeEl.textContent = fmt(a.currentTime) + ' / ' + fmt(dur);
                if (scrub) scrub.setAttribute('aria-valuenow', Math.round(pct));
            }

            allAudios.forEach(function(audio) {
                audio.addEventListener('timeupdate', function() {
                    if (audio === activeAudio()) syncProgress();
                });
                audio.addEventListener('loadedmetadata', function() {
                    if (audio === activeAudio()) syncProgress();
                });
                audio.addEventListener('ended', function() {
                    if (audio === activeAudio()) {
                        setPlayVisual(player, false);
                        syncProgress();
                    }
                });
            });

            if (playBtn) {
                playBtn.addEventListener('click', function() {
                    const a = activeAudio();
                    if (!a) return;
                    if (a.paused) {
                        pauseAllAudio();
                        a.play();
                        setPlayVisual(player, true);
                    } else {
                        a.pause();
                        setPlayVisual(player, false);
                    }
                });
            }

            sourceBtns.forEach(function(btn) {
                btn.addEventListener('click', function() {
                    const nextEngine = btn.getAttribute('data-engine');
                    if (nextEngine === activeEngine) return;
                    const prev = activeAudio();
                    const wasPlaying = prev && !prev.paused;
                    const pos = prev ? prev.currentTime : 0;
                    if (prev) prev.pause();
                    activeEngine = nextEngine;
                    player.setAttribute('data-active', activeEngine);
                    sourceBtns.forEach(function(b) {
                        b.setAttribute('aria-pressed', b.getAttribute('data-engine') === activeEngine ? 'true' : 'false');
                    });
                    const next = activeAudio();
                    if (next) {
                        try { next.currentTime = pos; } catch (_) {}
                        if (wasPlaying) {
                            next.play();
                            setPlayVisual(player, true);
                        }
                    }
                    syncProgress();
                });
            });

            if (scrub) {
                scrub.addEventListener('click', function(e) {
                    const a = activeAudio();
                    if (!a || !a.duration) return;
                    const rect = scrub.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    a.currentTime = ratio * a.duration;
                    syncProgress();
                });
            }
        });

        goTo(0);
    });
});