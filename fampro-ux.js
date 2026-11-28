// FAMpro Évents — améliorations d’ergonomie et d’accessibilité communes (modernisation, novembre 2026).
// Chargé en dernier sur chaque page. Aucun appel réseau, aucune écriture de données :
// ce script ne fait qu’ajouter des attributs d’accessibilité, des classes d’état et des raccourcis clavier
// sur l’interface existante. Si une partie échoue, l’application continue de fonctionner comme avant.
(() => {
  'use strict';
  const root = document.documentElement;
  const isAdmin = root.classList.contains('fp-admin');

  // 1. Garder la feuille de design en dernière position dans <head> : les styles ajoutés
  //    dynamiquement par l’application restent ainsi surchargés par le design commun.
  const design = document.getElementById('fp-design');
  const keepDesignLast = () => {
    if (design && design.parentNode === document.head && document.head.lastElementChild !== design) document.head.append(design);
  };
  keepDesignLast();
  if (design) new MutationObserver(keepDesignLast).observe(document.head, { childList: true });

  // 2. Noms accessibles des boutons qui n’affichent qu’un symbole.
  const iconNames = {
    '↻': 'Actualiser les données', '⇥': 'Se déconnecter', '☰': 'Ouvrir le menu', '✕': 'Fermer', '×': 'Fermer',
    '＋': 'Nouvelle réservation', '+': 'Ajouter', '‹': 'Précédent', '›': 'Suivant', '🔔': 'Rappels'
  };
  function nameIconButtons(scope) {
    scope.querySelectorAll('button:not([aria-label]), a[href]:not([aria-label])').forEach(el => {
      const text = el.textContent.trim();
      if (/[\p{L}\p{N}]/u.test(text)) return;
      const label = el.getAttribute('title') || iconNames[text];
      if (label) el.setAttribute('aria-label', label);
    });
  }

  // 3. Champs sans étiquette visible : nom accessible tiré du texte d’aide.
  function nameFields(scope) {
    scope.querySelectorAll('input:not([type=hidden]):not([aria-label]):not([aria-labelledby]), select:not([aria-label]):not([aria-labelledby]), textarea:not([aria-label]):not([aria-labelledby])').forEach(field => {
      if (field.labels && field.labels.length) return;
      if (field.name === 'website' && field.tabIndex === -1) { field.setAttribute('aria-hidden', 'true'); field.autocomplete = 'off'; return; }
      // Étiquette visible placée juste avant le champ mais non reliée : on la relie.
      const previous = field.previousElementSibling;
      if (previous?.tagName === 'LABEL' && !previous.htmlFor && field.id) { previous.htmlFor = field.id; return; }
      const hint = (field.placeholder || field.title || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
      if (hint) field.setAttribute('aria-label', hint);
      else if (field.id === 'reservationClient') field.setAttribute('aria-label', 'Client');
    });
  }

  // 4. Éléments cliquables qui ne sont pas des boutons (cartes de réservation, de client…) :
  //    accessibles au clavier (Tab, Entrée, Espace) et annoncés comme boutons.
  function makeClickablesFocusable(scope) {
    scope.querySelectorAll('[onclick]:not(button):not(a):not(input):not(select):not(summary):not([tabindex]), .card.click:not([tabindex])').forEach(el => {
      el.tabIndex = 0;
      if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const el = event.target;
    if (!(el instanceof HTMLElement) || el.getAttribute('role') !== 'button' || /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName)) return;
    event.preventDefault();
    el.click();
  });

  // 5. Écrans vides : petite illustration pour les distinguer d’un oubli.
  function decorateEmpty(scope) {
    scope.querySelectorAll('.empty:not([data-fp-empty])').forEach(el => {
      el.dataset.fpEmpty = '1';
      if (el.classList.contains('calendar-day')) return;
      const icon = document.createElement('span');
      icon.className = 'fp-empty-icon';
      icon.setAttribute('aria-hidden', 'true');
      el.prepend(icon);
    });
  }

  function enhance(scope = document) {
    try { nameIconButtons(scope); nameFields(scope); if (isAdmin) { makeClickablesFocusable(scope); decorateEmpty(scope); } } catch (error) { console.warn('FAMpro UX', error); }
  }

  // Les listes sont redessinées en permanence : on regroupe les mises à jour à chaque image.
  let pending = false;
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; enhance(); markCurrentPage(); }); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  enhance();

  // ---------- Pages publiques (client, connexion, confirmation, services) ----------

  // Bouton d’envoi occupé : indicateur pendant que l’application traite la demande.
  //   L’application désactive déjà le bouton ; on l’annonce (aria-busy) jusqu’à sa réactivation.
  document.addEventListener('submit', event => {
    const button = event.submitter || event.target.querySelector?.('button[type=submit]');
    if (!button) return;
    let frames = 0;
    const watch = () => {
      if (button.disabled) { button.setAttribute('aria-busy', 'true'); requestAnimationFrame(watch); return; }
      if (button.hasAttribute('aria-busy')) { button.removeAttribute('aria-busy'); return; }
      if (++frames < 10) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }, true);

  // Bouton « Retour » flottant : se retire en défilant vers le bas, revient en remontant.
  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    const y = window.scrollY, back = document.querySelector('.client-context-back.is-floating');
    if (back && Math.abs(y - lastY) > 6) back.classList.toggle('fp-tucked', y > lastY && y > 160);
    lastY = y;
  }, { passive: true });

  if (root.classList.contains('fp-client')) {
    // Repère « ✓ n dans la demande » sur les cartes du catalogue déjà choisies.
    const markSelected = () => {
      const chosen = new Map([...document.querySelectorAll('#clientMaterialChoice .choice-row')].map(row => [row.querySelector('.choice-name')?.textContent.trim(), row.querySelector('.choice-count')?.textContent.trim()]));
      document.querySelectorAll('#materiel .catalog-item').forEach(card => {
        const name = card.querySelector('b')?.textContent.trim(), count = chosen.get(name), add = card.querySelector('.catalog-add');
        card.classList.toggle('fp-selected', Boolean(count));
        if (count) card.dataset.fpCount = `✓ ${count} dans la demande`; else delete card.dataset.fpCount;
        if (add && !add.disabled) {
          if (count) add.setAttribute('aria-label', `Ajouter encore ${name} (${count} déjà dans la demande)`);
          else add.removeAttribute('aria-label');
        }
      });
    };
    // Catalogue sans résultat : message adapté (recherche ou catalogue vide) et actions utiles.
    const improveEmptyCatalog = () => {
      const empty = document.querySelector('#materiel .catalog-empty');
      if (!empty || empty.dataset.fpDone) return;
      empty.dataset.fpDone = '1';
      empty.setAttribute('role', 'status');
      const search = document.getElementById('catalog-search');
      const filter = document.querySelector('.catalog-filters button.active')?.dataset.category || 'Tous';
      const actions = document.createElement('div');
      actions.className = 'fp-empty-actions';
      if (search?.value.trim() || filter !== 'Tous') {
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Voir tout le matériel';
        reset.onclick = () => {
          if (search) { search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); }
          document.querySelector('.catalog-filters button[data-category="Tous"]')?.click();
          search?.focus();
        };
        actions.append(reset);
      } else {
        empty.textContent = 'Le catalogue est en cours de mise à jour. Décrivez votre besoin dans la demande de réservation ou appelez-nous.';
      }
      const call = document.createElement('a');
      call.href = 'tel:+221772875252';
      call.textContent = '📞 77 287 52 52';
      actions.append(call);
      empty.append(actions);
    };
    // Formulaire de réservation : message lisible quand des champs obligatoires manquent.
    const bookingForm = document.getElementById('booking-form'), formMessage = document.getElementById('form-message');
    bookingForm?.addEventListener('invalid', () => {
      if (formMessage && !formMessage.textContent.trim()) {
        formMessage.className = 'message error';
        formMessage.textContent = 'Complétez les champs obligatoires signalés par *, puis renvoyez la demande.';
      }
    }, true);
    bookingForm?.addEventListener('input', () => {
      if (formMessage?.textContent.startsWith('Complétez les champs obligatoires')) { formMessage.textContent = ''; formMessage.className = 'message'; }
    });
    // Succès : le message de confirmation est amené à l’écran.
    if (formMessage) new MutationObserver(() => {
      if (formMessage.classList.contains('success')) formMessage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }).observe(formMessage, { attributes: true, attributeFilter: ['class'] });
    // Espace client : écrans vides, chargement, erreur avec « Réessayer ».
    const improvePortal = () => {
      document.querySelectorAll('#portal-content p.sub:not([data-fp])').forEach(note => {
        note.dataset.fp = '1';
        const text = note.textContent.trim();
        if (/^Aucun/.test(text)) note.classList.add('fp-empty-note');
        if (/^Chargement/.test(text)) { note.classList.add('fp-loading-note'); note.setAttribute('role', 'status'); }
      });
      const message = document.getElementById('portal-message');
      if (message?.classList.contains('error') && /Impossible de charger votre espace/.test(message.textContent) && !message.querySelector('.fp-retry')) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'fp-retry';
        retry.textContent = 'Réessayer';
        retry.onclick = () => { if (typeof window.loadPortal === 'function') { message.textContent = ''; message.className = 'message'; window.loadPortal(); } };
        message.append(retry);
        message.setAttribute('role', 'alert');
        message.scrollIntoView({ block: 'center' });
      }
    };
    const clientPass = () => { try { markSelected(); improveEmptyCatalog(); improvePortal(); } catch (error) { console.warn('FAMpro UX', error); } };
    let clientPending = false;
    new MutationObserver(() => { if (clientPending) return; clientPending = true; requestAnimationFrame(() => { clientPending = false; clientPass(); }); })
      .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
    clientPass();
  }

  if (!isAdmin) return;

  // 6. Administration : page courante annoncée (aria-current) dans les menus.
  function currentSection() {
    return [...document.querySelectorAll('main > section')].find(section => !section.classList.contains('hidden'))?.id || 'home';
  }
  function markCurrentPage() {
    const current = currentSection();
    document.querySelectorAll('.desktop-menu button, nav button, .mobile-menu-list button').forEach(button => {
      const target = button.dataset.page || (button.getAttribute('onclick') || '').match(/show\('([^']+)'/)?.[1];
      if (!target) return;
      if (target === current) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }
  document.querySelector('nav')?.setAttribute('aria-label', 'Navigation principale');

  // Menu latéral : le symbole de tête passe dans une colonne fixe pour aligner les libellés.
  //    Le texte du bouton est conservé à l’identique (les droits d’accès le recherchent par libellé).
  function alignMenuIcons() {
    document.querySelectorAll('.desktop-menu button:not([data-fp-ico])').forEach(button => {
      if ([...button.childNodes].some(node => node.nodeType !== Node.TEXT_NODE)) return;
      const match = button.textContent.match(/^\s*([^\p{L}\p{N}\s]+)[\s\u00a0]*(.+)$/u);
      if (!match) return;
      button.dataset.fpIco = '1';
      const icon = document.createElement('span');
      icon.className = 'fp-ico';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = match[1];
      const label = document.createElement('span');
      label.textContent = match[2].trim();
      button.replaceChildren(icon, label);
    });
  }
  alignMenuIcons();
  new MutationObserver(alignMenuIcons).observe(document.querySelector('.desktop-menu') || document.createElement('div'), { childList: true, subtree: false });
  document.querySelector('.desktop-menu')?.setAttribute('aria-label', 'Menu de l’administration');

  // 7. Changement de page : le titre reçoit le focus pour les lecteurs d’écran,
  //    seulement quand la navigation vient du clavier ou d’un lecteur d’écran (pas au toucher).
  let keyboardNavigation = false;
  document.addEventListener('keydown', () => { keyboardNavigation = true; }, true);
  document.addEventListener('pointerdown', () => { keyboardNavigation = false; }, true);
  if (typeof window.show === 'function') {
    const previousShow = window.show;
    window.show = function (...args) {
      const result = previousShow.apply(this, args);
      markCurrentPage();
      if (keyboardNavigation) {
        const title = document.getElementById(args[0])?.querySelector('h1, .title');
        if (title) { title.tabIndex = -1; title.focus({ preventScroll: false }); }
      }
      return result;
    };
  }
  markCurrentPage();
  // Titre mobile de la première page (il n’était renseigné qu’après un premier changement de page).
  const mobileTitle = document.querySelector('.head .brand span');
  if (mobileTitle && !mobileTitle.dataset.page && currentSection() === 'home') mobileTitle.dataset.page = 'Tableau de bord';

  // 8. Premier chargement : squelettes au lieu de listes vides tant que les données arrivent.
  const connection = document.getElementById('connection');
  if (connection) {
    const update = () => {
      const syncing = /Synchronisation|Connexion sécurisée/.test(connection.textContent);
      root.classList.toggle('fp-syncing', syncing);
      document.querySelector('main')?.setAttribute('aria-busy', String(syncing));
      if (!syncing) { observer.disconnect(); document.querySelector('main')?.removeAttribute('aria-busy'); }
    };
    const observer = new MutationObserver(update);
    observer.observe(connection, { childList: true, characterData: true, subtree: true });
    connection.setAttribute('role', 'status');
    update();
  }

  // 9. Export Excel : la bibliothèque (≈ 1 Mo) n’est plus chargée à l’ouverture de l’administration,
  //    seulement au premier export, avec la même version et la même empreinte d’intégrité.
  const EXCELJS = {
    src: 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
    integrity: 'sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz'
  };
  let excelLoading = null;
  function loadExcel() {
    if (window.ExcelJS) return Promise.resolve();
    excelLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = EXCELJS.src;
      script.integrity = EXCELJS.integrity;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => { excelLoading = null; reject(new Error('ExcelJS')); };
      document.head.append(script);
    });
    return excelLoading;
  }
  if (typeof window.exportAdminReport === 'function') {
    const exportReport = window.exportAdminReport;
    window.exportAdminReport = async function (...args) {
      const button = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
      button?.setAttribute('aria-busy', 'true');
      try { await loadExcel(); } catch { /* exportReport affiche déjà le message « module Excel indisponible ». */ }
      finally { button?.removeAttribute('aria-busy'); }
      return exportReport.apply(this, args);
    };
    // Le bouton « Télécharger Excel » garde une référence directe à l’ancienne fonction.
    document.querySelectorAll('#reports button').forEach(button => {
      if (button.onclick === exportReport) button.onclick = window.exportAdminReport;
    });
  }
})();
