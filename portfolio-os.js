(() => {
  'use strict';
  const desktop = document.getElementById('desktop');
  const windows = [...document.querySelectorAll('.os-window')];
  const runningApps = document.getElementById('runningApps');
  const startMenu = document.getElementById('startMenu');
  const startButton = document.getElementById('startButton');
  const notificationPanel = document.getElementById('notificationPanel');
  const notificationButton = document.getElementById('notificationButton');
  const desktopContext = document.getElementById('desktopContext');
  let topZ = 30;
  let dragState = null;
  let resizeState = null;

  const appMap = new Map(windows.map(win => [win.dataset.app, win]));

  // Carga diferida real: las imágenes y el PDF de ventanas cerradas no consumen red al entrar.
  function hydrateWindow(win) {
    if (!win || win.dataset.hydrated === '1') return;
    win.querySelectorAll('img[data-src]').forEach(img => {
      const src = img.dataset.src;
      if (src) { img.src = src; img.removeAttribute('data-src'); }
    });
    win.dataset.hydrated = '1';
  }

  function getApp(app) { return appMap.get(app); }
  function focusWindow(win) {
    if (!win || !win.classList.contains('is-open') || win.classList.contains('is-minimized')) return;
    topZ += 1;
    windows.forEach(w => w.classList.remove('is-active'));
    win.classList.add('is-active');
    win.style.zIndex = topZ;
    syncTaskbar();
  }
  function openApp(app) {
    const win = getApp(app);
    if (!win) return;
    hydrateWindow(win);
    win.classList.remove('window-closing','is-minimized');
    win.classList.add('is-open');
    win.setAttribute('aria-hidden','false');
    focusWindow(win);
    if (app === 'projects' && window.matchMedia('(max-width:720px)').matches) {
      const scroller = win.querySelector('.window-body.explorer-app');
      if (scroller) requestAnimationFrame(() => scroller.scrollTo({top:0,left:0,behavior:'auto'}));
    }
    if (app === 'cv' && window.matchMedia('(max-width:720px)').matches) {
      // La vista por imágenes es la más compatible en móviles; evita iframes PDF en blanco.
      setTimeout(() => {
        if (typeof setPdfMode === 'function') setPdfMode('preview');
        const viewer=win.querySelector('.pdf-app');
        if(viewer) viewer.scrollTo({top:0,left:0,behavior:'auto'});
      }, 0);
    }
    closeStart();
    closeNotifications();
    closeContext();
    if (app === 'terminal') setTimeout(() => document.getElementById('terminalInput')?.focus(), 120);
  }
  function closeWindow(win) {
    win?.querySelector('video')?.pause();
    if (!win) return;
    win.classList.add('window-closing');
    setTimeout(() => {
      win.classList.remove('is-open','is-active','is-minimized','is-maximized','window-closing');
      win.setAttribute('aria-hidden','true');
      syncTaskbar();
      focusTopWindow();
    }, 130);
  }
  function minimizeWindow(win) {
    win?.querySelector('video')?.pause();
    win.classList.add('is-minimized');
    win.classList.remove('is-active');
    syncTaskbar();
    focusTopWindow();
  }
  function toggleMaximize(win) {
    if (!win) return;
    win.classList.toggle('is-maximized');
    const icon = win.querySelector('[data-window-action="maximize"] i');
    if (icon) icon.className = win.classList.contains('is-maximized') ? 'far fa-clone' : 'far fa-square';
    focusWindow(win);
  }
  function focusTopWindow() {
    const visible = windows.filter(w => w.classList.contains('is-open') && !w.classList.contains('is-minimized'));
    if (!visible.length) return;
    visible.sort((a,b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0));
    focusWindow(visible[visible.length - 1]);
  }
  function syncTaskbar() {
    const staticApps = new Set([...document.querySelectorAll('[data-static-task]')].map(el => el.dataset.staticTask));
    document.querySelectorAll('[data-static-task]').forEach(btn => {
      const win = getApp(btn.dataset.staticTask);
      const running = win?.classList.contains('is-open');
      const active = win?.classList.contains('is-active') && !win?.classList.contains('is-minimized');
      btn.classList.toggle('is-running', !!running);
      btn.classList.toggle('is-active', !!active);
    });
    runningApps.innerHTML = '';
    windows.filter(w => w.classList.contains('is-open') && !staticApps.has(w.dataset.app)).forEach(win => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.taskApp = win.dataset.app;
      btn.title = win.dataset.title || win.dataset.app;
      btn.innerHTML = `<i class="${win.dataset.icon || 'far fa-window-maximize'}"></i>`;
      btn.classList.toggle('is-active', win.classList.contains('is-active') && !win.classList.contains('is-minimized'));
      btn.addEventListener('click', () => taskbarToggle(win.dataset.app));
      runningApps.appendChild(btn);
    });
  }
  function taskbarToggle(app) {
    const win = getApp(app);
    if (!win || !win.classList.contains('is-open')) return openApp(app);
    if (win.classList.contains('is-minimized')) { win.classList.remove('is-minimized'); return focusWindow(win); }
    if (win.classList.contains('is-active')) return minimizeWindow(win);
    focusWindow(win);
  }

  document.addEventListener('click', event => {
    const opener = event.target.closest('[data-open-app]');
    if (opener) { event.preventDefault(); openApp(opener.dataset.openApp); return; }
    const actionButton = event.target.closest('[data-window-action]');
    if (actionButton) {
      const win = actionButton.closest('.os-window');
      const action = actionButton.dataset.windowAction;
      if (action === 'close') closeWindow(win);
      if (action === 'minimize') minimizeWindow(win);
      if (action === 'maximize') toggleMaximize(win);
    }
  });
  document.querySelectorAll('[data-static-task]').forEach(btn => btn.addEventListener('click', event => { event.stopPropagation(); taskbarToggle(btn.dataset.staticTask); }));
  windows.forEach(win => win.addEventListener('pointerdown', () => focusWindow(win)));

  // Drag windows.
  document.querySelectorAll('[data-drag-handle]').forEach(handle => {
    handle.addEventListener('dblclick', event => { if (!event.target.closest('.window-controls')) toggleMaximize(handle.closest('.os-window')); });
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('.window-controls')) return;
      const win = handle.closest('.os-window');
      if (win.classList.contains('is-maximized') || window.innerWidth <= 720) return;
      const rect = win.getBoundingClientRect();
      dragState = {win, offsetX:event.clientX-rect.left, offsetY:event.clientY-rect.top};
      handle.setPointerCapture?.(event.pointerId);
      focusWindow(win);
    });
  });
  document.querySelectorAll('.window-resizer').forEach(handle => handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || window.innerWidth <= 720) return;
    const win = handle.closest('.os-window');
    if (win.classList.contains('is-maximized')) return;
    const rect = win.getBoundingClientRect();
    resizeState = {win,startX:event.clientX,startY:event.clientY,startW:rect.width,startH:rect.height};
    handle.setPointerCapture?.(event.pointerId); focusWindow(win); event.preventDefault();
  }));
  document.addEventListener('pointermove', event => {
    if (dragState) {
      const maxX = window.innerWidth - 120;
      const maxY = window.innerHeight - 90;
      const x = Math.min(Math.max(0,event.clientX-dragState.offsetX),maxX);
      const y = Math.min(Math.max(0,event.clientY-dragState.offsetY),maxY);
      Object.assign(dragState.win.style,{left:x+'px',top:y+'px'});
      dragState.win.style.removeProperty('width');
    }
    if (resizeState) {
      const w = Math.max(430,resizeState.startW+(event.clientX-resizeState.startX));
      const h = Math.max(300,resizeState.startH+(event.clientY-resizeState.startY));
      resizeState.win.style.width = Math.min(w,window.innerWidth-resizeState.win.offsetLeft)+'px';
      resizeState.win.style.height = Math.min(h,window.innerHeight-resizeState.win.offsetTop-58)+'px';
    }
  });
  document.addEventListener('pointerup', () => { dragState=null; resizeState=null; });

  // Start menu.
  function closeStart(){startMenu?.classList.remove('is-open');startMenu?.setAttribute('aria-hidden','true');startButton?.setAttribute('aria-expanded','false');}
  function toggleStart(){const opening=!startMenu.classList.contains('is-open');closeNotifications();closeContext();startMenu.classList.toggle('is-open',opening);startMenu.setAttribute('aria-hidden',opening?'false':'true');startButton.setAttribute('aria-expanded',opening?'true':'false');}
  startButton?.addEventListener('click', event => {event.stopPropagation();toggleStart();});

  // Notifications.
  function closeNotifications(){notificationPanel?.classList.remove('is-open');notificationPanel?.setAttribute('aria-hidden','true');}
  notificationButton?.addEventListener('click', event => {event.stopPropagation();const opening=!notificationPanel.classList.contains('is-open');closeStart();closeContext();notificationPanel.classList.toggle('is-open',opening);notificationPanel.setAttribute('aria-hidden',opening?'false':'true');});
  document.getElementById('clearNotifications')?.addEventListener('click',()=>{notificationPanel.querySelectorAll('article').forEach(n=>n.remove());document.querySelector('.notification-dot')?.remove();});

  // Desktop context menu.
  function closeContext(){desktopContext?.classList.remove('is-open');desktopContext?.setAttribute('aria-hidden','true');}
  desktop?.addEventListener('contextmenu', event => {if(event.target.closest('.os-window,.taskbar,.start-menu,.notification-panel'))return;event.preventDefault();closeStart();closeNotifications();desktopContext.style.left=Math.min(event.clientX,window.innerWidth-220)+'px';desktopContext.style.top=Math.min(event.clientY,window.innerHeight-190)+'px';desktopContext.classList.add('is-open');desktopContext.setAttribute('aria-hidden','false');});
  document.getElementById('contextRefresh')?.addEventListener('click',()=>{closeContext();document.querySelectorAll('.desktop-icon').forEach((el,i)=>{el.animate([{transform:'translateY(-2px)',opacity:.65},{transform:'none',opacity:1}],{duration:180,delay:i*18});});});
  document.addEventListener('click', event => {if(!event.target.closest('.start-menu,.start-button'))closeStart();if(!event.target.closest('.notification-panel,#notificationButton'))closeNotifications();if(!event.target.closest('.desktop-context'))closeContext();});
  document.addEventListener('keydown', event => {if(event.key==='Escape'){closeStart();closeNotifications();closeContext();document.getElementById('certificateLightbox')?.classList.remove('is-open');}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();toggleStart();}});

  // Desktop icons: Windows-like double click, touch/single click also opens.
  document.querySelectorAll('.desktop-icon').forEach(icon => {
    icon.addEventListener('dblclick',()=>openApp(icon.dataset.openApp));
    let tapTimer=0;
    icon.addEventListener('click',()=>{if(window.matchMedia('(pointer:coarse)').matches){clearTimeout(tapTimer);tapTimer=setTimeout(()=>openApp(icon.dataset.openApp),110);}});
  });

  // Project search/filter.
  const projectItems=[...document.querySelectorAll('.project-item')];
  function filterProjects(query=''){const q=query.toLowerCase();let count=0;projectItems.forEach(item=>{const show=item.dataset.project.toLowerCase().includes(q);item.classList.toggle('is-hidden',!show);if(show)count++;});document.getElementById('projectCount').textContent=`${count} elemento${count===1?'':'s'}`;}
  document.querySelectorAll('[data-project-filter]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.explorer-sidebar button').forEach(b=>b.classList.remove('active'));btn.classList.add('active');const f=btn.dataset.projectFilter==='all'?'':btn.dataset.projectFilter;filterProjects(f);}));

  // Certificate viewer.
  const certBox=document.getElementById('certificateLightbox');
  document.querySelectorAll('.certificate-thumb').forEach(btn=>btn.addEventListener('click',()=>{document.getElementById('certificateImage').src=btn.dataset.certSrc;document.getElementById('certificateImage').alt=btn.dataset.certTitle;document.getElementById('certificateCaption').textContent=btn.dataset.certTitle;certBox.classList.add('is-open');certBox.setAttribute('aria-hidden','false');}));
  document.querySelectorAll('[data-cert-close]').forEach(btn=>btn.addEventListener('click',()=>{certBox.classList.remove('is-open');certBox.setAttribute('aria-hidden','true');document.getElementById('certificateImage').src='';}));

  // Terminal.
  const terminalForm=document.getElementById('terminalForm');
  const terminalInput=document.getElementById('terminalInput');
  const terminalOutput=document.getElementById('terminalOutput');
  const commands={
    help:()=>`Comandos: <span class="term-accent">about</span>, experience, projects, skills, certificates, cv, contact, apps, date, clear`,
    about:()=>{openApp('about');return '<span class="term-success">Abriendo Sobre mí...</span>';},
    experience:()=>{openApp('experience');return '<span class="term-success">Abriendo Experiencia...</span>';},
    projects:()=>{openApp('projects');return '<span class="term-success">Abriendo Proyectos...</span>';},
    skills:()=>{openApp('skills');return '<span class="term-success">Abriendo Habilidades...</span>';},
    certificates:()=>{openApp('certificates');return '<span class="term-success">Abriendo Certificaciones...</span>';},
    cv:()=>{openApp('cv');return '<span class="term-success">Abriendo AlejandroCV.pdf...</span>';},
    contact:()=>{openApp('contact');return '<span class="term-success">Abriendo Contacto...</span>';},
    apps:()=>{openApp('apps');return '<span class="term-success">Abriendo Apps...</span>';},
    date:()=>new Intl.DateTimeFormat('es-MX',{dateStyle:'full',timeStyle:'medium'}).format(new Date()),
    clear:()=>{terminalOutput.innerHTML='';return '';}
  };
  terminalForm?.addEventListener('submit',event=>{event.preventDefault();const raw=terminalInput.value.trim();if(!raw)return;const command=raw.toLowerCase();terminalOutput.insertAdjacentHTML('beforeend',`<p><span class="term-muted">C:\\Alejandro\\Portfolio&gt;</span> ${escapeHtml(raw)}</p>`);const result=commands[command]?commands[command]():`'<span class="term-accent">${escapeHtml(raw)}</span>' no se reconoce como comando. Escribe <strong>help</strong>.`;if(result)terminalOutput.insertAdjacentHTML('beforeend',`<p>${result}</p>`);terminalInput.value='';terminalOutput.parentElement.scrollTop=terminalOutput.parentElement.scrollHeight;});
  function escapeHtml(s){return s.replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));}

  // Clock.
  function updateClock(){const now=new Date();document.getElementById('clockTime').textContent=now.toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'});document.getElementById('clockDate').textContent=now.toLocaleDateString('es-MX',{day:'2-digit',month:'2-digit',year:'numeric'});document.getElementById('trayClock').title=now.toLocaleString('es-MX',{dateStyle:'full',timeStyle:'short'});}
  updateClock();setInterval(updateClock,1000);

  // Settings / wallpaper.
  const savedWallpaper=localStorage.getItem('avgWallpaper')||'aurora';
  function setWallpaper(name){desktop.classList.remove('wallpaper-aurora','wallpaper-midnight','wallpaper-mesh');desktop.classList.add('wallpaper-'+name);localStorage.setItem('avgWallpaper',name);document.querySelectorAll('[data-wallpaper]').forEach(b=>b.classList.toggle('active',b.dataset.wallpaper===name));}
  setWallpaper(savedWallpaper);
  document.querySelectorAll('[data-wallpaper]').forEach(btn=>btn.addEventListener('click',()=>setWallpaper(btn.dataset.wallpaper)));
  const bootSetting=document.getElementById('bootSetting');
  const bootEnabled=localStorage.getItem('avgBoot')!=='off';bootSetting.checked=bootEnabled;
  bootSetting.addEventListener('change',()=>localStorage.setItem('avgBoot',bootSetting.checked?'on':'off'));
  document.getElementById('resetDesktop')?.addEventListener('click',()=>{localStorage.removeItem('avgWallpaper');localStorage.removeItem('avgBoot');setWallpaper('aurora');bootSetting.checked=true;if(window.matchMedia('(max-width:720px)').matches){windows.forEach(w=>closeWindow(w));closeStart();closeNotifications();}else{windows.forEach(w=>{if(w.dataset.app!=='about')closeWindow(w);});openApp('about');}});

  // Selector flotante de idioma (Google Translate con la lista original del portafolio).
  const languageSwitcher=document.getElementById('languageSwitcher');
  const languageToggle=document.getElementById('languageToggle');
  const languageMenu=document.getElementById('languageMenu');
  const languageCurrent=document.getElementById('languageCurrent');
  const languageOptions=[...document.querySelectorAll('.language-option')];
  const allowed=['es','en','pt','zh-CN','tl','ko','ja'];
  const languageLabels={es:'ES',en:'EN',pt:'PT','zh-CN':'中文',tl:'FIL',ko:'KO',ja:'JA'};

  function readLanguage(){
    const match=document.cookie.match(/(?:^|;\s*)googtrans=\/es\/([^;]+)/);
    const cookie=match?decodeURIComponent(match[1]):'';
    const saved=localStorage.getItem('avgLanguage')||'';
    if(allowed.includes(saved)) return saved;
    if(allowed.includes(cookie)) return cookie;
    return 'es';
  }
  function updateLanguageUI(lang){
    if(languageCurrent) languageCurrent.textContent=languageLabels[lang]||'ES';
    languageOptions.forEach(option=>{
      const active=option.dataset.lang===lang;
      option.classList.toggle('is-active',active);
      option.setAttribute('aria-current',active?'true':'false');
    });
  }
  function clearTranslateCookie(){
    const expires='Thu, 01 Jan 1970 00:00:00 GMT';
    document.cookie=`googtrans=; expires=${expires}; path=/`;
    if(location.hostname&&location.hostname!=='localhost') document.cookie=`googtrans=; expires=${expires}; path=/; domain=.${location.hostname}`;
  }
  function setLanguage(lang){
    if(!allowed.includes(lang)) return;
    const videoWindow = getApp('video');
    if (videoWindow.classList.contains('is-open') && !videoWindow.classList.contains('is-minimized')) {
      const player = videoWindow.querySelector('video');
      sessionStorage.setItem('avgVideoResume', JSON.stringify({
        time: player.currentTime,
        playing: !player.paused && !player.ended
      }));
    }
    localStorage.setItem('avgLanguage',lang);
    clearTranslateCookie();
    if(lang!=='es'){
      const value=`/es/${lang}`;
      document.cookie=`googtrans=${value}; path=/; Max-Age=31536000; SameSite=Lax`;
      if(location.hostname&&location.hostname!=='localhost') document.cookie=`googtrans=${value}; path=/; domain=.${location.hostname}; Max-Age=31536000; SameSite=Lax`;
    }
    updateLanguageUI(lang);
    location.reload();
  }
  function closeLanguageMenu(){
    languageSwitcher?.classList.remove('is-open');
    languageToggle?.setAttribute('aria-expanded','false');
    languageMenu?.setAttribute('aria-hidden','true');
  }
  languageToggle?.addEventListener('click',event=>{
    event.stopPropagation();
    const opening=!languageSwitcher.classList.contains('is-open');
    languageSwitcher.classList.toggle('is-open',opening);
    languageToggle.setAttribute('aria-expanded',opening?'true':'false');
    languageMenu?.setAttribute('aria-hidden',opening?'false':'true');
  });
  languageOptions.forEach(btn=>btn.addEventListener('click',()=>setLanguage(btn.dataset.lang)));
  document.addEventListener('click',event=>{if(languageSwitcher&&!languageSwitcher.contains(event.target))closeLanguageMenu();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')closeLanguageMenu();});
  const activeLanguage=readLanguage();
  const videoWindow = getApp('video');
  const player = videoWindow.querySelector('video');
  const videoPath = activeLanguage === 'es' ? 'media/portafolio.mp4' : `media/portafolio-${activeLanguage}.mp4`;
  player.poster = activeLanguage === 'es' ? 'media/portada.jpg' : `media/portada-${activeLanguage}.jpg`;
  player.src = videoPath;
  videoWindow.querySelector('a').href = videoPath;
  updateLanguageUI(activeLanguage);
  if(activeLanguage!=='es'){
    window.googleTranslateElementInit=()=>{
      if(!window.google?.translate) return;
      new window.google.translate.TranslateElement({
        pageLanguage:'es', includedLanguages:allowed.join(','), autoDisplay:false
      },'google_translate_element');
    };
    const translateScript=document.createElement('script');
    translateScript.src='https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
    translateScript.async=true;
    document.head.appendChild(translateScript);
  }

  // Visor de CV: por defecto usa imágenes generadas desde el PDF para evitar
  // ventanas en blanco en navegadores que bloquean PDFs embebidos. La vista PDF
  // nativa sigue disponible bajo demanda.
  const cvWindow=document.getElementById('window-cv');
  const cvLanguage=document.getElementById('cvLanguage');

  function setCvLanguage(lang){
    if(!cvWindow || !allowed.includes(lang)) return;

    const suffix=lang==='es'?'':`-${lang}`;
    const fileName=`AlejandroCV${suffix}.pdf`;
    const revision='v=cv-language-3';
    const pdfPath=`downloads/${fileName}?${revision}`;
    const openLink=cvWindow.querySelector('[data-cv-open]');
    const downloadLink=cvWindow.querySelector('[data-cv-download]');
    const frame=cvWindow.querySelector('iframe[data-pdf-src]');
    const title=cvWindow.querySelector('.window-title span');
    cvLanguage.value=lang;
    openLink.href=pdfPath;
    downloadLink.href=pdfPath;
    downloadLink.download=fileName;
    frame.dataset.pdfSrc=`${pdfPath}#view=FitH&toolbar=1&navpanes=0`;
    if(frame.hasAttribute('src')) frame.src=frame.dataset.pdfSrc;
    frame.title=fileName;
    cvWindow.dataset.title=fileName;
    title.textContent=fileName;
    title.classList.add('notranslate');
    const localeFolder=lang==='es'?'':`${lang}/`;
    cvWindow.querySelectorAll('[data-cv-page]').forEach((button,index)=>{
      const preview=`downloads/cv-preview/${localeFolder}page-${index+1}.webp?${revision}`;
      button.dataset.cvPage=preview;
      button.querySelector('img').src=preview;
    });
    if(cvWindow.classList.contains('is-open')) syncTaskbar();
  }

  setCvLanguage(activeLanguage);
  cvLanguage.addEventListener('change',()=>setCvLanguage(cvLanguage.value));

  const pdfModeButtons=[...document.querySelectorAll('[data-pdf-mode]')];
  const pdfPanels=[...document.querySelectorAll('[data-pdf-panel]')];

  const mobileCv = window.matchMedia('(max-width: 720px), (pointer: coarse)');
  mobileCv.addEventListener('change', () => {
    if (mobileCv.matches) setPdfMode('preview');
  });

  function setPdfMode(mode){
    if(!cvWindow || !['preview','native'].includes(mode)) return;
    if (mobileCv.matches) mode = 'preview';
    pdfModeButtons.forEach(btn=>{
      const active=btn.dataset.pdfMode===mode;
      btn.classList.toggle('is-active',active);
      btn.setAttribute('aria-pressed',active?'true':'false');
    });
    pdfPanels.forEach(panel=>{
      const active=panel.dataset.pdfPanel===mode;
      panel.classList.toggle('is-active',active);
      panel.setAttribute('aria-hidden',active?'false':'true');
    });
    if(mode==='native'){
      const frame=cvWindow.querySelector('iframe[data-pdf-src]');
      if(frame && !frame.getAttribute('src')){
        frame.src=frame.dataset.pdfSrc;
      }
    }
  }
  pdfModeButtons.forEach(btn=>btn.addEventListener('click',()=>setPdfMode(btn.dataset.pdfMode)));
  setPdfMode('preview');

  // Vista ampliada del CV para móvil/tablet. No depende del lector PDF del navegador,
  // por lo que funciona también en Chrome/Android y Safari/iPhone.
  const cvLightbox=document.getElementById('cvMobileLightbox');
  const cvLightboxImage=document.getElementById('cvMobileImage');
  const cvLightboxStage=document.getElementById('cvMobileStage');
  const cvPageLabel=document.getElementById('cvMobilePageLabel');
  let cvZoom=1;
  function setCvZoom(level){
    if(!cvLightbox) return;
    cvZoom=Math.max(1,Math.min(3,level));
    cvLightbox.dataset.zoom=String(cvZoom);
    if(cvLightboxStage && cvZoom===1) cvLightboxStage.scrollTo({top:0,left:0,behavior:'auto'});
  }
  function openCvLightbox(button){
    if(!cvLightbox || !cvLightboxImage || !button) return;
    const src=button.dataset.cvPage;
    if(!src) return;
    cvLightboxImage.src=src;
    cvLightboxImage.alt=button.getAttribute('aria-label') || 'Página ampliada del currículum';
    if(cvPageLabel){
      const match=(button.getAttribute('aria-label')||'').match(/página\s+(\d+)/i);
      cvPageLabel.textContent=match?`Currículum · Página ${match[1]}`:'Currículum';
    }
    setCvZoom(1);
    cvLightbox.classList.add('is-open');
    cvLightbox.setAttribute('aria-hidden','false');
    document.body.classList.add('cv-lightbox-open');
    requestAnimationFrame(()=>cvLightbox.querySelector('[data-cv-close]')?.focus());
  }
  function closeCvLightbox(){
    if(!cvLightbox) return;
    cvLightbox.classList.remove('is-open');
    cvLightbox.setAttribute('aria-hidden','true');
    document.body.classList.remove('cv-lightbox-open');
    if(cvLightboxImage) cvLightboxImage.src='';
  }
  document.querySelectorAll('[data-cv-page]').forEach(button=>button.addEventListener('click',()=>openCvLightbox(button)));
  document.querySelector('[data-cv-close]')?.addEventListener('click',closeCvLightbox);
  document.querySelectorAll('[data-cv-zoom]').forEach(button=>button.addEventListener('click',()=>{
    setCvZoom(cvZoom+(button.dataset.cvZoom==='in'?1:-1));
  }));
  cvLightbox?.addEventListener('click',event=>{if(event.target===cvLightboxStage) closeCvLightbox();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape' && cvLightbox?.classList.contains('is-open')) closeCvLightbox();});

  // Boot screen.
  const boot=document.getElementById('bootScreen');
  function hideBoot(){boot.classList.add('is-hidden');sessionStorage.setItem('avgBootSeen','1');}
  document.getElementById('bootSkip')?.addEventListener('click',hideBoot);
  if(!bootEnabled || sessionStorage.getItem('avgBootSeen')==='1') hideBoot(); else setTimeout(hideBoot,480);

  // Initial state: desktop opens About; mobile starts on the app grid like a phone OS.
  const about=getApp('about');
  const mobileHome=window.matchMedia('(max-width:720px)').matches;
  if(about){
    if(mobileHome){
      about.classList.remove('is-open','is-active','is-minimized','is-maximized');
      about.setAttribute('aria-hidden','true');
    }else{
      about.style.zIndex=++topZ;
      about.classList.add('is-active');
      about.setAttribute('aria-hidden','false');
    }
  }

  // Prevent stale desktop positioning from affecting mobile after rotation/resizing.
  function normalizeResponsiveWindows(){
    if(window.matchMedia('(max-width:720px)').matches){
      windows.forEach(win=>{
        win.classList.remove('is-maximized');
        win.style.removeProperty('left');
        win.style.removeProperty('top');
        win.style.removeProperty('width');
        win.style.removeProperty('height');
      });
    }
  }
  normalizeResponsiveWindows();
  window.addEventListener('resize',normalizeResponsiveWindows,{passive:true});
  window.addEventListener('orientationchange',()=>setTimeout(normalizeResponsiveWindows,80),{passive:true});
  const resume = sessionStorage.getItem('avgVideoResume');
  if (resume) {
    sessionStorage.removeItem('avgVideoResume');
    const state = JSON.parse(resume);
    openApp('video');
    player.addEventListener('loadedmetadata', () => {
      player.currentTime = Math.min(state.time, player.duration);
      if (state.playing) player.play().catch(() => {});
    }, { once: true });
    player.load();
  }
  syncTaskbar();
})();
