/* Cuenta opcional y sincronización del historial (Firebase Auth + Firestore).
   Sin sesión, la app funciona igual que antes: todo queda en IndexedDB. */
(function () {
  // Estos valores son públicos: la protección la dan las reglas de Firestore (firestore.rules)
  const firebaseConfig = {
    apiKey: 'AIzaSyBb4OIk3B6gEL3FebS_HkGyF0znRqSdAEs',
    authDomain: 'qr-generador-pro.firebaseapp.com',
    projectId: 'qr-generador-pro',
    storageBucket: 'qr-generador-pro.firebasestorage.app',
    messagingSenderId: '28872344413',
    appId: '1:28872344413:web:6908b1d6490d4997c05eb4'
  };

  const $ = id => document.getElementById(id);
  const ui = {
    btnAccount: $('btn-account'), dialog: $('auth-dialog'), title: $('auth-title'),
    guest: $('auth-guest'), user: $('auth-user'), email: $('auth-email'), password: $('auth-password'),
    error: $('auth-error'), userEmail: $('auth-user-email'), sync: $('sync-status'),
    banner: $('upload-banner'), bannerText: $('upload-banner-text'), btnUpload: $('btn-upload-local')
  };

  let F, auth, fs, unsubscribe, currentUser = null, leaving = false;

  const messages = {
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/invalid-email': 'El correo no es válido.',
    'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Inicia sesión.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/password-does-not-meet-requirements': 'La contraseña no cumple los requisitos.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
    'auth/network-request-failed': 'Sin conexión. Inténtalo de nuevo.',
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permítela e inténtalo de nuevo.',
    'auth/popup-closed-by-user': 'Se cerró la ventana de Google.',
    'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase.',
    'auth/operation-not-allowed': 'Este método de acceso no está activado en Firebase.',
    'auth/account-exists-with-different-credential': 'Ese correo usa otro método de acceso.'
  };

  function setMessage(text, ok = false) {
    ui.error.textContent = text;
    ui.error.classList.toggle('is-ok', ok);
  }

  async function run(action) {
    setMessage('');
    ui.dialog.setAttribute('aria-busy', 'true');
    try {
      await action();
    } catch (err) {
      console.error(err);
      setMessage(messages[err.code] || 'No se pudo completar. Inténtalo de nuevo.');
    } finally {
      ui.dialog.removeAttribute('aria-busy');
    }
  }

  function credentials() {
    const email = ui.email.value.trim();
    const password = ui.password.value;
    if (!email || !password) throw { code: 'auth/invalid-credential' };
    return [email, password];
  }

  // ---------- Almacén en la nube con la misma forma que usa la app ----------
  async function docId(record) {
    // Id derivado del contenido: subir dos veces lo mismo no duplica
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
      JSON.stringify([record.url, record.title, record.notes, record.color, record.ecc, record.createdAt])));
    return [...new Uint8Array(bytes)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function createCloudStore(uid, onReady) {
    const path = ['users', uid, 'qrRecords'];
    const col = F.collection(fs, ...path);
    let list = [];
    let ready = false;

    const failed = err => {
      console.error(err);
      showToast('No se pudo sincronizar con tu cuenta', 'error');
      ui.sync.textContent = 'Error de sincronización. Revisa las reglas de Firestore.';
    };

    const store = {
      toArray: async () => list.slice(),
      get: async id => list.find(r => r.id === id),
      // Sin await: Firestore guarda primero en el dispositivo y envía cuando hay conexión
      async add(record) {
        const id = await docId(record);
        F.setDoc(F.doc(fs, ...path, id), record).catch(failed);
      },
      async delete(id) {
        F.deleteDoc(F.doc(fs, ...path, id)).catch(failed);
      },
      async bulkAdd(records) {
        for (let i = 0; i < records.length; i += 400) {
          const batch = F.writeBatch(fs);
          for (const record of records.slice(i, i + 400)) {
            batch.set(F.doc(fs, ...path, await docId(record)), record);
          }
          batch.commit().catch(failed);
        }
      }
    };

    unsubscribe = F.onSnapshot(col, { includeMetadataChanges: true }, snapshot => {
      const next = snapshot.docs
        .filter(d => /^[\w-]+$/.test(d.id) && isValidHttpUrl(d.data().url))
        .map(d => ({ ...normalizeRecord(d.data()), id: d.id }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const changed = JSON.stringify(next) !== JSON.stringify(list);
      list = next;
      ui.sync.textContent = snapshot.metadata.hasPendingWrites ? 'Cambios pendientes de sincronizar'
        : snapshot.metadata.fromCache ? 'Sin conexión: se muestra la copia guardada' : 'Sincronizado';
      if (!ready) { ready = true; onReady(store); }
      else if (changed) renderHistoryList(dom.inputSearchHistory.value);
    }, failed);

    return store;
  }

  // ---------- Historial local: subir solo si el usuario lo decide ----------
  const dismissedKey = () => `qr-upload-dismissed-${currentUser.uid}`;

  async function pendingLocal() {
    const local = (await db.qrRecords.toArray()).map(normalizeRecord);
    return onlyNewRecords(local, await historyStore.cloud.toArray());
  }

  async function refreshUploadOffer() {
    const pending = historyStore.cloud ? (await pendingLocal()).length : 0;
    let dismissed = false;
    try { dismissed = !!currentUser && !!localStorage.getItem(dismissedKey()); } catch (_) {}
    ui.banner.classList.toggle('hidden', !pending || dismissed);
    ui.bannerText.textContent = `Hay ${pending} registro(s) solo en este dispositivo.`;
    ui.btnUpload.classList.toggle('hidden', !pending);
    ui.btnUpload.textContent = `Subir historial local (${pending})`;
  }

  async function uploadLocal() {
    const pending = await pendingLocal();
    if (pending.length) await historyStore.cloud.bulkAdd(pending);
    showToast(`${pending.length} registro(s) agregados a tu cuenta`);
    await refreshUploadOffer();
  }

  // ---------- Sesión ----------
  function showSignedIn(user) {
    ui.btnAccount.textContent = 'Mi cuenta';
    ui.title.textContent = 'Mi cuenta';
    ui.userEmail.textContent = user.email || '';
    ui.guest.classList.add('hidden');
    ui.user.classList.remove('hidden');
  }

  async function leave() {
    if (leaving) return;
    leaving = true;
    unsubscribe?.();
    historyStore.cloud = null;
    // No dejar datos de la cuenta en este equipo
    try {
      await F.terminate(fs);
      await F.clearIndexedDbPersistence(fs);
    } catch (err) {
      console.warn('No se pudo borrar la copia sin conexión', err);
    }
    location.reload();
  }

  function onUser(user) {
    if (!user) {
      if (currentUser) leave();
      return;
    }
    currentUser = user;
    showSignedIn(user);
    if (ui.dialog.open) ui.dialog.close();
    unsubscribe?.();
    createCloudStore(user.uid, async store => {
      historyStore.cloud = store;
      setHistoryScope(true);
      await renderHistoryList(dom.inputSearchHistory.value);
      refreshUploadOffer();
    });
  }

  function wireUi() {
    ui.btnAccount.addEventListener('click', () => {
      setMessage('');
      if (currentUser && historyStore.cloud) refreshUploadOffer();
      ui.dialog.showModal();
    });
    $('btn-auth-close').addEventListener('click', () => ui.dialog.close());

    $('auth-form').addEventListener('submit', e => {
      e.preventDefault();
      run(() => F.signInWithEmailAndPassword(auth, ...credentials()));
    });
    $('btn-register').addEventListener('click', () => run(async () => {
      const { user } = await F.createUserWithEmailAndPassword(auth, ...credentials());
      await F.sendEmailVerification(user).catch(console.warn);
      showToast('Cuenta creada. Revisa tu correo para verificarlo.');
    }));
    $('btn-reset-password').addEventListener('click', () => run(async () => {
      const email = ui.email.value.trim();
      if (!email) { setMessage('Escribe tu correo arriba.'); return; }
      await F.sendPasswordResetEmail(auth, email);
      setMessage('Si existe una cuenta con ese correo, recibirás un enlace.', true);
    }));
    $('btn-google').addEventListener('click', () => run(() => F.signInWithPopup(auth, new F.GoogleAuthProvider())));

    let confirmLeave = false;
    $('btn-signout').addEventListener('click', () => run(async () => {
      const synced = await Promise.race([
        F.waitForPendingWrites(fs).then(() => true),
        new Promise(resolve => setTimeout(() => resolve(false), 3000))
      ]);
      if (!synced && !confirmLeave) {
        confirmLeave = true;
        setMessage('Hay cambios sin sincronizar que se perderán. Pulsa de nuevo para salir igualmente.');
        return;
      }
      await F.signOut(auth);
    }));

    ui.btnUpload.addEventListener('click', () => run(async () => { await uploadLocal(); ui.dialog.close(); }));
    $('btn-banner-upload').addEventListener('click', () => uploadLocal().catch(err => {
      console.error(err);
      showToast('No se pudo subir el historial', 'error');
    }));
    $('btn-banner-dismiss').addEventListener('click', () => {
      try { localStorage.setItem(dismissedKey(), '1'); } catch (_) {}
      ui.banner.classList.add('hidden');
    });
  }

  // El SDK se carga aparte para no retrasar el generador; si falla, la app sigue en modo local
  const script = document.createElement('script');
  script.src = 'vendor/firebase.bundle.js';
  script.onload = () => {
    try {
      F = window.FirebaseSDK;
      const app = F.initializeApp(firebaseConfig);
      auth = F.getAuth(app);
      auth.languageCode = 'es';
      fs = F.initializeFirestore(app, {
        localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() })
      });
      wireUi();
      ui.btnAccount.classList.remove('hidden');
      F.onAuthStateChanged(auth, onUser);
    } catch (err) {
      console.error('Sincronización no disponible', err);
    }
  };
  document.body.appendChild(script);
})();
