# Fire TV Wall Art

Transforme ta Fire TV encadrée en tableau numérique. Contrôle depuis ton Mac mini M4 quelles oeuvres afficher, en image unique ou en diaporama.

## Architecture

- **`firetv-app/`** — App Android TV (Kotlin) qui tourne sur la Fire TV. Affiche les images plein écran en 4K et reçoit les commandes via WebSocket.
- **`mac-server/`** — Serveur Node.js sur le Mac mini. Sert les images du dossier `mac-server/images/` et offre une interface web dans ton navigateur pour tout contrôler.

## Communication

```
[Navigateur Mac] ──HTTP──> [Serveur Node.js sur Mac] <──WebSocket──> [App Fire TV]
                                      │
                                      └──HTTP──> (sert les fichiers image)
```

Les deux appareils doivent être sur le même réseau Wi-Fi.

---

## 1. Démarrage du serveur Mac

### Prérequis
Installe Node.js (v18 ou +) :
```bash
brew install node
```

### Lancement
```bash
cd mac-server
npm install
npm start
```

Le serveur écoute sur le port `7878`. Note l'adresse IP locale du Mac :
```bash
ipconfig getifaddr en0   # Wi-Fi
ipconfig getifaddr en1   # Ethernet
```

Ouvre ton navigateur sur `http://localhost:7878` pour le panneau de contrôle.

### Ajouter des images
Dépose tes fichiers (JPG/PNG/WebP) dans `mac-server/images/`. Le serveur les détecte automatiquement (rafraîchis la page).

**Recommandation :** images en résolution `3840×2160` (4K) pour remplir le cadre sans perte.

---

## 2. Installation de l'app Fire TV

### Option A — Android Studio (recommandé)
1. Ouvre `firetv-app/` dans Android Studio
2. Branche ta Fire TV en ADB (voir plus bas) ou connecte un émulateur Android TV
3. Clique Run

### Option B — Ligne de commande
```bash
cd firetv-app
./gradlew assembleDebug
# APK généré à app/build/outputs/apk/debug/app-debug.apk
```

### Activer ADB sur la Fire TV
1. **Paramètres** → **Mon Fire TV** → **À propos** → clique 7 fois sur « Build »
2. Retour → **Options de développeur** → active **Débogage ADB** et **Applications de sources inconnues**

### Installer l'APK
Récupère l'IP de la Fire TV (Paramètres → Réseau) puis :
```bash
adb connect <IP_FIRE_TV>:5555
adb install firetv-app/app/build/outputs/apk/debug/app-debug.apk
```

### Première configuration
Au premier lancement, l'app demande l'**adresse du serveur Mac** (ex. `192.168.1.42:7878`). Entre-la avec la télécommande.

---

## 3. Utilisation

Dans le navigateur du Mac (`http://localhost:7878`) :

- **Mode Image unique** — clique sur une vignette, elle s'affiche sur la TV
- **Mode Diaporama** — sélectionne plusieurs images, règle l'intervalle (10s à 24h), choisis l'ordre (séquentiel / aléatoire), démarre
- **Mode Remplissage** — « cover » (remplit le cadre, coupe léger) ou « fit » (image entière, bandes noires)
- **Transition** — fondu enchaîné, coupure franche, durée réglable
- **Veille** — écran noir pour éteindre visuellement sans fermer l'app

Les réglages restent actifs tant que le serveur Mac tourne. Pour qu'il démarre automatiquement au boot du Mac, voir la section « Démarrage auto » plus bas.

---

## Démarrage auto du serveur sur Mac

Crée `~/Library/LaunchAgents/com.wallart.server.plist` :

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.wallart.server</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>/Users/TON_USER/Appfiretvwallart/mac-server/server.js</string>
  </array>
  <key>WorkingDirectory</key><string>/Users/TON_USER/Appfiretvwallart/mac-server</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
```

Active-le : `launchctl load ~/Library/LaunchAgents/com.wallart.server.plist`

---

## Dépannage

- **La TV ne se connecte pas** → vérifie que Mac et Fire TV sont sur le même Wi-Fi. Le pare-feu Mac peut bloquer ; autorise Node.js dans Préférences Système → Sécurité.
- **Images floues** → utilise des sources 4K. L'app charge à pleine résolution.
- **Écran noir** → l'app se met en veille si aucune image n'est demandée. Envoie une image depuis le panneau Mac.
