document.addEventListener('DOMContentLoaded', () => {
    // 1. Navigation Scroll Effect
    const navbar = document.querySelector('.navbar');
    if (navbar) {
        window.addEventListener('scroll', () => {
            if (window.scrollY > 40) {
                navbar.classList.add('scrolled');
            } else {
                navbar.classList.remove('scrolled');
            }
        });
        
        // Run initial check in case page is loaded scrolled down
        if (window.scrollY > 40) {
            navbar.classList.add('scrolled');
        }
    }

    // 2. Responsive Burger Menu
    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('.nav-menu');
    const navCtaMobile = document.querySelector('.nav-cta-mobile');
    if (hamburger && navMenu) {
        hamburger.addEventListener('click', () => {
            hamburger.classList.toggle('active');
            navMenu.classList.toggle('active');
        });

        // Close menu when a nav link is clicked
        document.querySelectorAll('.nav-link').forEach(link => {
            link.addEventListener('click', () => {
                hamburger.classList.remove('active');
                navMenu.classList.remove('active');
            });
        });
        
        // Close menu when mobile CTA buttons are clicked
        if (navCtaMobile) {
            navCtaMobile.querySelectorAll('a').forEach(link => {
                link.addEventListener('click', () => {
                    hamburger.classList.remove('active');
                    navMenu.classList.remove('active');
                });
            });
        }
    }

    // 3. Stats Counter Animation (Intersection Observer)
    const stats = document.querySelectorAll('.stat-number');
    if (stats.length > 0) {
        const countUp = (element) => {
            const target = parseInt(element.getAttribute('data-target'), 10);
            const suffix = element.getAttribute('data-suffix') || '';
            let count = 0;
            const duration = 1800; // ms
            const steps = 50;
            const stepVal = Math.ceil(target / steps);
            const intervalTime = Math.floor(duration / steps);
            
            const timer = setInterval(() => {
                count += stepVal;
                if (count >= target) {
                    element.textContent = target.toLocaleString() + suffix;
                    clearInterval(timer);
                } else {
                    element.textContent = count.toLocaleString() + suffix;
                }
            }, intervalTime);
        };

        const statsObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    countUp(entry.target);
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.25 });

        stats.forEach(stat => statsObserver.observe(stat));
    }

    // 4. Testimonials Slider
    const track = document.querySelector('.testimonials-track');
    const slides = Array.from(document.querySelectorAll('.testimonial-slide'));
    const nextBtn = document.querySelector('.slider-btn.next');
    const prevBtn = document.querySelector('.slider-btn.prev');
    const dotsContainer = document.querySelector('.slider-dots');

    if (track && slides.length > 0) {
        let currentIndex = 0;
        
        // Create Dots
        slides.forEach((_, idx) => {
            const dot = document.createElement('div');
            dot.classList.add('slider-dot');
            if (idx === 0) dot.classList.add('active');
            dot.addEventListener('click', () => goToSlide(idx));
            dotsContainer.appendChild(dot);
        });
        
        const dots = Array.from(document.querySelectorAll('.slider-dot'));

        const updateDots = () => {
            dots.forEach((dot, idx) => {
                if (idx === currentIndex) dot.classList.add('active');
                else dot.classList.remove('active');
            });
        };

        const goToSlide = (index) => {
            if (index < 0) index = slides.length - 1;
            if (index >= slides.length) index = 0;
            currentIndex = index;
            track.style.transform = `translateX(-${currentIndex * 100}%)`;
            updateDots();
        };

        if (nextBtn) nextBtn.addEventListener('click', () => goToSlide(currentIndex + 1));
        if (prevBtn) prevBtn.addEventListener('click', () => goToSlide(currentIndex - 1));

        // Auto play slider
        let autoPlay = setInterval(() => goToSlide(currentIndex + 1), 6500);
        
        // Pause auto play on hover
        const sliderContainer = document.querySelector('.testimonials-slider');
        if (sliderContainer) {
            sliderContainer.addEventListener('mouseenter', () => clearInterval(autoPlay));
            sliderContainer.addEventListener('mouseleave', () => {
                autoPlay = setInterval(() => goToSlide(currentIndex + 1), 6500);
            });
        }
    }

    // 5. iOS Segmented Controls for Bangla AI Ethics Sandbox
    const diverseSegments = document.querySelectorAll('#diverse-segments .segmented-item');
    const qualitySegments = document.querySelectorAll('#quality-segments .segmented-item');
    
    if (diverseSegments.length > 0 && qualitySegments.length > 0) {
        const biasGauge = document.getElementById('bias-gauge-fill');
        const biasVal = document.getElementById('bias-gauge-val');
        const accuracyGauge = document.getElementById('accuracy-gauge-fill');
        const accuracyVal = document.getElementById('accuracy-gauge-val');
        const studentsGauge = document.getElementById('students-gauge-fill');
        const studentsVal = document.getElementById('students-gauge-val');
        
        const sandboxStatus = document.getElementById('sandbox-status-text');
        const sandboxDescription = document.getElementById('sandbox-desc');
        
        let diverseVal = 50; // default
        let qualityVal = 60; // default
        
        const updateSandbox = () => {
            // Calculate Bias & Accuracy localized for Bangla NLP translation
            const bias = Math.max(100 - diverseVal, 5);
            const accuracy = Math.round((qualityVal * 0.6) + (diverseVal * 0.4));
            
            // Total university students in Bangladesh: 4.40 million
            const representedPct = diverseVal / 100;
            const representedNum = (representedPct * 4.4).toFixed(2);
            
            const strokeDash = 125.6; // Circumference of r=20 circle (2 * PI * 20 = 125.6)
            
            if (biasGauge) {
                const biasPct = (bias / 100) * strokeDash;
                biasGauge.style.strokeDasharray = `${biasPct} ${strokeDash}`;
                biasVal.textContent = bias + '%';
                
                // system coloring
                if (bias > 50) {
                    biasGauge.style.stroke = 'var(--bd-text-muted)'; // red-alert indicator
                    biasGauge.style.color = '#ff3b30';
                } else if (bias > 25) {
                    biasGauge.style.stroke = '#ff9500'; // Warning
                } else {
                    biasGauge.style.stroke = 'var(--bd-mint-accent)';
                }
            }
            
            if (accuracyGauge) {
                const accuracyPct = (accuracy / 100) * strokeDash;
                accuracyGauge.style.strokeDasharray = `${accuracyPct} ${strokeDash}`;
                accuracyVal.textContent = accuracy + '%';
                
                if (accuracy > 75) {
                    accuracyGauge.style.stroke = 'var(--bd-mint-accent)';
                } else if (accuracy > 45) {
                    accuracyGauge.style.stroke = '#ff9500';
                } else {
                    accuracyGauge.style.stroke = '#ff3b30';
                }
            }

            if (studentsGauge) {
                const studentsPct = representedPct * strokeDash;
                studentsGauge.style.strokeDasharray = `${studentsPct} ${strokeDash}`;
                if (studentsVal) {
                    studentsVal.textContent = representedNum + 'M';
                }
            }
            
            // Localized Bangla translation dialect description messages
            if (bias > 55) {
                sandboxStatus.innerHTML = '<span style="color: #ff3b30">⚠️ REGIONAL BIAS DETECTED</span>';
                sandboxDescription.textContent = 'Dialect Failure: The model relies heavily on Dhaka standard dialects, causing complete translation errors and failing to comprehend regional Bangla dialects (e.g. Sylheti, Chittagonian).';
            } else if (accuracy < 50) {
                sandboxStatus.innerHTML = '<span style="color: #ff9500">⚠️ LOW TRANSLATION ACCURACY</span>';
                sandboxDescription.textContent = 'Syntax Failure: While dialect representation is moderate, the datasets contain heavy grammar mistakes, generating gibberish and incorrect Bangla outputs.';
            } else if (bias <= 25 && accuracy >= 75) {
                sandboxStatus.innerHTML = '<span style="color: var(--bd-mint-accent)">✨ BANGLA NLP MODEL OPTIMIZED</span>';
                sandboxDescription.textContent = 'Ethical & Robust: Successfully represents regional dialects from all 64 districts in Bangladesh with pristine corpus training. This is the model standard created by AI4BD.';
            } else {
                sandboxStatus.innerHTML = '<span style="color: var(--bd-mint-accent)">⚙️ MODERATE PERFORMANCE</span>';
                sandboxDescription.textContent = 'Sub-optimal State: The translation accuracy is acceptable, but carries subtle dialect biases. Increasing dataset diversity will minimize regional translation errors.';
            }
        };
        
        // Diverse Data Segments Selector
        diverseSegments.forEach(seg => {
            seg.addEventListener('click', () => {
                diverseSegments.forEach(s => s.classList.remove('active'));
                seg.classList.add('active');
                diverseVal = parseInt(seg.getAttribute('data-val'), 10);
                updateSandbox();
            });
        });
        
        // Quality Data Segments Selector
        qualitySegments.forEach(seg => {
            seg.addEventListener('click', () => {
                qualitySegments.forEach(s => s.classList.remove('active'));
                seg.classList.add('active');
                qualityVal = parseInt(seg.getAttribute('data-val'), 10);
                updateSandbox();
            });
        });
        
        // Run initial calculations
        updateSandbox();
    }

    // 6. Accordion Panel for FAQs (Chevron & dividers)
    const accordionHeaders = document.querySelectorAll('.accordion-header');
    accordionHeaders.forEach(header => {
        header.addEventListener('click', () => {
            const item = header.parentElement;
            const content = item.querySelector('.accordion-content');
            const icon = header.querySelector('i');
            
            // Toggle active
            item.classList.toggle('active');
            
            if (item.classList.contains('active')) {
                content.style.maxHeight = content.scrollHeight + 'px';
                if (icon) {
                    icon.style.transform = 'rotate(180deg)';
                    icon.style.color = 'var(--bd-mint-accent)';
                }
            } else {
                content.style.maxHeight = '0px';
                if (icon) {
                    icon.style.transform = 'rotate(0deg)';
                    icon.style.color = 'var(--bd-text-body)';
                }
            }
            
            // Close other items
            document.querySelectorAll('.accordion-item').forEach(otherItem => {
                if (otherItem !== item && otherItem.classList.contains('active')) {
                    otherItem.classList.remove('active');
                    otherItem.querySelector('.accordion-content').style.maxHeight = '0px';
                    const otherIcon = otherItem.querySelector('.accordion-header i');
                    if (otherIcon) {
                        otherIcon.style.transform = 'rotate(0deg)';
                        otherIcon.style.color = 'var(--bd-text-body)';
                    }
                }
            });
        });
    });

    // 7. Scroll Reveal animations
    const revealElements = document.querySelectorAll('.reveal');
    if (revealElements.length > 0) {
        const revealObserver = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('reveal-active');
                }
            });
        }, { threshold: 0.12 });

        revealElements.forEach(element => revealObserver.observe(element));
    }

    const styleEl = document.createElement('style');
    styleEl.innerHTML = `
        .reveal {
            opacity: 0;
            transform: translateY(20px);
            transition: opacity var(--transition-bd), transform var(--transition-bd);
        }
        .reveal-active {
            opacity: 1;
            transform: translateY(0);
        }
        .reveal.reveal-left {
            transform: translateX(-25px);
        }
        .reveal.reveal-right {
            transform: translateX(25px);
        }
        .reveal.reveal-left.reveal-active, .reveal.reveal-right.reveal-active {
            transform: translateX(0);
        }
    `;
    document.head.appendChild(styleEl);

    // 8. Form handling (HUD custom alert modals)
    const newsletterForms = document.querySelectorAll('.newsletter-form');
    newsletterForms.forEach(form => {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const emailInput = form.querySelector('input[type="email"]');
            if (emailInput && emailInput.value.trim() !== '') {
                showModal('🎉 Subscribed', `Thank you for joining our AI4BD newsletter list. Regular insights will be delivered to <strong>${emailInput.value}</strong>.`);
                emailInput.value = '';
            }
        });
    });

    const contactForm = document.getElementById('partner-form');
    if (contactForm) {
        contactForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = document.getElementById('partner-name').value;
            const org = document.getElementById('partner-org').value;
            
            showModal('📋 Application Sent', `Thank you, <strong>${name}</strong> from <strong>${org}</strong>! Our investment and partner team will review your details and contact you within 2 business days.`);
            contactForm.reset();
        });
    }

    // 9. Donation preset selection segmented controls & Confetti
    const donateButtons = document.querySelectorAll('.donation-amount-btn');
    const customAmountInput = document.getElementById('custom-donation-amount');
    
    if (donateButtons.length > 0) {
        donateButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                donateButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                if (customAmountInput) {
                    customAmountInput.value = '';
                }
            });
        });
        
        if (customAmountInput) {
            customAmountInput.addEventListener('input', () => {
                donateButtons.forEach(b => b.classList.remove('active'));
            });
        }
    }

    const donateForm = document.getElementById('donate-form');
    if (donateForm) {
        donateForm.addEventListener('submit', (e) => {
            e.preventDefault();
            let amount = '';
            const activeBtn = document.querySelector('.donation-amount-btn.active');
            
            if (activeBtn) {
                amount = activeBtn.getAttribute('data-val');
            } else if (customAmountInput && customAmountInput.value) {
                amount = '$' + customAmountInput.value;
            } else {
                amount = '$50';
            }
            
            showModal('💖 Thank You!', `Your mock sponsorship investment of <strong>${amount}</strong> was successful. Thank you for empowering Bangla tech students and supporting AI4BD!`, true);
            donateForm.reset();
            donateButtons.forEach(b => b.classList.remove('active'));
            if (donateButtons[1]) donateButtons[1].classList.add('active'); // Reset to default
        });
    }

    // premium HUD style Alert modal
    const showModal = (title, message, triggerConfetti = false) => {
        const existingModal = document.querySelector('.custom-modal-overlay');
        if (existingModal) existingModal.remove();

        const overlay = document.createElement('div');
        overlay.className = 'custom-modal-overlay';
        
        const modal = document.createElement('div');
        modal.className = 'custom-modal bd-glass';
        modal.innerHTML = `
            <h3>${title}</h3>
            <p>${message}</p>
            <button class="modal-action-btn">Dismiss</button>
        `;
        
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        
        setTimeout(() => {
            overlay.classList.add('active');
            modal.classList.add('active');
        }, 10);
        
        const closeModal = () => {
            overlay.classList.remove('active');
            modal.classList.remove('active');
            setTimeout(() => overlay.remove(), 250);
        };
        
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal();
        });
        
        modal.querySelector('.modal-action-btn').addEventListener('click', closeModal);
        
        if (triggerConfetti) {
            launchConfetti();
        }
    };

    // Confetti particles function (Mint & Deep Forest color scheme)
    const launchConfetti = () => {
        const canvas = document.createElement('canvas');
        canvas.style.position = 'fixed';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.pointerEvents = 'none';
        canvas.style.zIndex = '9999';
        document.body.appendChild(canvas);
        
        const ctx = canvas.getContext('2d');
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        
        const particles = [];
        const colors = ['#00e5a3', '#00ffcc', '#012b24', '#004d40', '#34c759'];
        
        for (let i = 0; i < 120; i++) {
            particles.push({
                x: canvas.width / 2,
                y: canvas.height + 15,
                vx: (Math.random() - 0.5) * 12,
                vy: -Math.random() * 18 - 8,
                size: Math.random() * 6 + 4,
                color: colors[Math.floor(Math.random() * colors.length)],
                rotation: Math.random() * 360,
                rSpeed: Math.random() * 8 - 4
            });
        }
        
        const animateConfetti = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            let active = false;
            
            particles.forEach(p => {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.35; // gravity
                p.vx *= 0.98; // wind resistance
                p.rotation += p.rSpeed;
                
                if (p.y < canvas.height + 15) {
                    active = true;
                }
                
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate((p.rotation * Math.PI) / 180);
                ctx.fillStyle = p.color;
                ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
                ctx.restore();
            });
            
            if (active) {
                requestAnimationFrame(animateConfetti);
            } else {
                canvas.remove();
            }
        };
        
        animateConfetti();
    };

    // HUD dynamic modal styling
    const modalStyle = document.createElement('style');
    modalStyle.innerHTML = `
        .custom-modal-overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 18, 15, 0.45);
            backdrop-filter: blur(8px);
            display: flex;
            align-items: center;
            justify-content: center;
            opacity: 0;
            transition: opacity var(--transition-bd);
            z-index: 9998;
            padding: 1.5rem;
        }
        .custom-modal-overlay.active {
            opacity: 1;
        }
        .custom-modal {
            border-radius: 14px;
            padding: 1.5rem 0 0 0;
            max-width: 290px;
            width: 100%;
            box-shadow: var(--bd-shadow-lg);
            text-align: center;
            transform: scale(0.9);
            transition: transform var(--transition-bd);
            overflow: hidden;
            display: flex;
            flex-direction: column;
            border: 1px solid var(--bd-mint-accent);
        }
        .custom-modal.active {
            transform: scale(1);
        }
        .custom-modal h3 {
            font-size: 1.05rem;
            font-weight: 700;
            color: var(--bd-mint-accent);
            margin-bottom: 0.35rem;
            padding: 0 1rem;
        }
        .custom-modal p {
            color: var(--bd-text-body);
            font-size: 0.8rem;
            line-height: 1.35;
            padding: 0 1rem 1.25rem 1rem;
        }
        .modal-action-btn {
            width: 100%;
            padding: 0.85rem 0;
            background: var(--bd-mint-accent);
            border: none;
            font-family: inherit;
            font-size: 0.95rem;
            font-weight: 700;
            color: var(--bd-dark-bg);
            cursor: pointer;
            transition: var(--transition-bd-fast);
            outline: none;
        }
        .modal-action-btn:active {
            background-color: var(--bd-mint-hover);
        }
    `;
    document.head.appendChild(modalStyle);
});
