<p align="center">
  <img src="assets/icon.png" alt="nSFTP" width="128">
</p>

<h1 align="center">nSFTP</h1>

<p align="center">
  <strong>Connectez vos serveurs SFTP à VS Code et éditez vos fichiers distants directement dans l’Explorateur.</strong>
</p>

<p align="center">
  <a href="https://github.com/Noums75/vscode-nSFTP/releases/latest"><img alt="Dernière version" src="https://img.shields.io/github/v/release/Noums75/vscode-nSFTP"></a>
  <a href="https://github.com/Noums75/vscode-nSFTP/actions/workflows/build-and-release.yml"><img alt="Tests et VSIX" src="https://github.com/Noums75/vscode-nSFTP/actions/workflows/build-and-release.yml/badge.svg"></a>
  <img alt="VS Code 1.85+" src="https://img.shields.io/badge/VS%20Code-1.85%2B-007ACC">
  <a href="https://github.com/Noums75/vscode-nSFTP/blob/main/LICENSE"><img alt="Tous droits réservés" src="https://img.shields.io/badge/license-All%20rights%20reserved-lightgrey"></a>
</p>

<p align="center">
  <a href="https://github.com/Noums75/vscode-nSFTP/releases/latest"><strong>Télécharger la dernière version</strong></a> ·
  <a href="https://github.com/Noums75/vscode-nSFTP/blob/main/CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/Noums75/vscode-nSFTP/tree/main/src">Code source</a> ·
  <a href="#english-quick-start">English quick start</a>
</p>

nSFTP permet d’ouvrir plusieurs serveurs SFTP côte à côte dans l’Explorateur de VS Code. Les fichiers sont chargés à la demande : `Ctrl+S` ou `⌘S` enregistre directement sur le serveur, sans étape de synchronisation manuelle. L’interface s’adapte à la langue de VS Code, en français ou en anglais.

**Auteur :** [Noums](https://github.com/Noums75) · **Identifiant :** `Noums.nsftp`

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Installer ou mettre à jour](#installer-ou-mettre-à-jour)
- [Démarrage rapide](#démarrage-rapide)
- [Configuration](#configuration)
- [Commandes](#commandes)
- [Sécurité et limites](#sécurité-et-limites)
- [Développement](#développement)
- [Support et licence](#support-et-licence)
- [English quick start](#english-quick-start)

## Fonctionnalités

| Fonctionnalité | Description |
| --- | --- |
| Multi-serveurs | Plusieurs dossiers SFTP accessibles côte à côte dans l’Explorateur. |
| Édition distante | Chargement à la demande, création, modification, déplacement, renommage et suppression selon les droits du compte. |
| Profils | Connexions mémorisées et réutilisables, avec dossier distant personnalisable. |
| Authentification SSH | Mot de passe, clé privée locale ou agent SSH. |
| Vérification du serveur | Contrôle d’empreinte SHA-256 et blocage en cas de changement de clé d’hôte. |
| Gestion des secrets | Mémorisation facultative dans VS Code SecretStorage. |
| Mode lecture seule | Consultation des fichiers sans actions d’écriture via nSFTP. |
| Interface bilingue | Français ou anglais selon la langue de VS Code. |

## Installer ou mettre à jour

**Prérequis :** VS Code 1.85 ou plus récent, sous Windows, macOS ou Linux.

### Installation manuelle (VSIX)

1. Téléchargez `nsftp-X.Y.Z.vsix` depuis la [dernière release GitHub](https://github.com/Noums75/vscode-nSFTP/releases/latest).
2. Dans VS Code, ouvrez **Extensions → … → Installer à partir d’un VSIX…**.
3. Sélectionnez le fichier et rechargez VS Code si nécessaire.

> [!IMPORTANT]
> Depuis la version 1.0.1, l’identifiant est `Noums.nsftp` (auparavant `Noums75.nsftp`). VS Code considère cette version comme une nouvelle extension. Enregistrez vos modifications, déconnectez vos sessions et notez les paramètres des profils avant de désactiver l’ancienne extension. Les profils, empreintes SSH et secrets ne sont pas transférés automatiquement : recréez vos profils, vérifiez les empreintes avec l’administrateur et ressaisissez vos secrets. Supprimez l’ancienne extension seulement après avoir vérifié que la nouvelle fonctionne. Ne gardez pas les deux extensions actives en même temps.

### Installation rapide (terminal)

Téléchargez [`install-nsftp.cjs`](https://github.com/Noums75/vscode-nSFTP/releases/latest/download/install-nsftp.cjs) depuis la dernière release. Installez Node.js 22 ou plus récent et assurez-vous que la commande `code` est disponible dans le PATH (sur macOS : **Shell Command: Install 'code' command in PATH**).

Depuis le dossier contenant le script :

```sh
node install-nsftp.cjs
```

L’installateur autonome télécharge le dernier VSIX stable, le vérifie avec `SHA256SUMS`, l’installe via la commande `code` puis nettoie ses fichiers temporaires. Relancez-le pour une mise à jour manuelle. Aucun clone de dépôt ni paquet npm n’est nécessaire ; pour un autre éditeur ou profil, installez le VSIX manuellement.

### Mises à jour automatiques

Depuis la version 1.1.0, les mises à jour GitHub sont activées par défaut. nSFTP recherche la dernière version stable environ trois secondes après le démarrage, puis toutes les heures. Si une version plus récente est disponible, il télécharge le VSIX, vérifie sa somme SHA-256, l’identifiant de l’extension et la version du paquet avant de l’installer. Une notification propose de recharger VS Code au moment de votre choix, après avoir enregistré votre travail et terminé vos sessions.

- **Vérifier maintenant :** exécutez **nSFTP : Rechercher des mises à jour** dans la palette de commandes. Si les mises à jour automatiques sont désactivées, une confirmation précède l’installation.
- **Désactiver les vérifications et installations automatiques :** ouvrez les paramètres utilisateur et désactivez `nsftp.updates.autoUpdate`. Le changement prend effet immédiatement ; les vérifications manuelles restent possibles.
- **Case Auto Update de VS Code :** sur les versions compatibles, nSFTP tente de réactiver la case pour le VSIX épinglé du profil courant, si les paramètres globaux le permettent. Les réglages globaux de VS Code ne sont pas modifiés.

La case de la fiche Extensions concerne le Marketplace ; le réglage `nsftp.updates.autoUpdate` contrôle les mises à jour GitHub indépendamment. Les versions 1.0.0 et 1.0.1 nécessitent une installation manuelle du nouveau VSIX pour bénéficier du service de mise à jour. Celui-ci ne demande aucune donnée de connexion SFTP.

## Démarrage rapide

1. Dans l’Explorateur de VS Code, développez **nSFTP**, puis cliquez sur **+**. Vous pouvez également utiliser **nSFTP : Nouveau profil** dans la palette de commandes.
2. Saisissez l’hôte, le port SSH (22 par défaut), l’utilisateur et le dossier distant, par exemple `/srv/site`.
3. Choisissez un mot de passe, une clé privée locale ou l’agent SSH, puis le mode **Lecture seule** ou lecture/écriture. Donnez un nom au profil.
4. Si nécessaire, saisissez le mot de passe ou la phrase secrète de la clé. Vous pouvez le mémoriser après une connexion réussie ou l’utiliser une seule fois.
5. Comparez l’empreinte SHA-256 affichée à celle communiquée par l’administrateur du serveur avant de l’approuver.
6. Ouvrez le dossier **SFTP · nom du profil** dans l’Explorateur et éditez vos fichiers normalement.

> [!CAUTION]
> En mode lecture/écriture, enregistrer un fichier modifie immédiatement le serveur. Les suppressions distantes sont définitives. Utilisez le mode lecture seule pour une simple consultation et conservez une sauvegarde des fichiers importants.

### Exemples

Exemple de profil pour ouvrir un dossier Web distant (valeurs fictives) :

| Champ | Exemple |
| --- | --- |
| Nom du profil | Site de développement |
| Hôte | `sftp.example.com` |
| Port | `22` |
| Utilisateur | `developer` |
| Dossier distant | `/srv/site` |
| Authentification | Clé privée locale |
| Accès | Lecture seule ou lecture/écriture |

VS Code peut redémarrer les extensions lors d’un changement d’espace de travail. nSFTP tente de rétablir les sessions que vous venez d’ouvrir. Un secret utilisé une seule fois peut être redemandé.

## Configuration

Ouvrez **Paramètres** (`Ctrl+,` / `⌘,`) et recherchez `nsftp`, ou personnalisez vos paramètres utilisateur dans le fichier `settings.json`.

### Connexions et fichiers

| Paramètre | Valeur par défaut | Rôle |
| --- | --- | --- |
| `nsftp.remoteRoot` | `/` | Dossier distant absolu proposé aux nouveaux profils. |
| `nsftp.maxFileSizeMB` | `32` | Taille maximale par fichier en lecture et en écriture, de 1 à 512 Mio. Reconnectez le profil pour appliquer une modification de cette limite. |

### Mises à jour (paramètres utilisateur)

| Paramètre | Valeur par défaut | Rôle |
| --- | --- | --- |
| `nsftp.updates.autoUpdate` | `true` | Vérifie et installe les versions stables de GitHub au démarrage et toutes les heures. |

### Exemple de configuration

```jsonc
{
  "nsftp.remoteRoot": "/srv/site",
  "nsftp.maxFileSizeMB": 64,
  "nsftp.updates.autoUpdate": true
}
```

Les paramètres de connexion propres à chaque serveur sont gérés dans la vue **nSFTP**. Aucun mot de passe ni fichier de configuration contenant des secrets n’est ajouté au projet.

## Commandes

Ouvrez la palette de commandes (`Ctrl+Shift+P` / `⌘⇧P`).

| Commande | Identifiant | Action |
| --- | --- | --- |
| **Nouveau profil** | `nsftp.newProfile` | Créer et connecter un profil avec **+**. |
| **Se connecter** | `nsftp.connect` | Ouvrir un autre serveur ou reconnecter un profil existant. |
| **Se déconnecter** | `nsftp.disconnect` | Retirer le dossier après enregistrement des fichiers ; conserve le profil. |
| **Actualiser l’Explorateur** | `nsftp.refresh` | Voir les changements effectués par d’autres clients. |
| **Basculer le mode lecture seule** | `nsftp.toggleReadOnly` | Modifier les droits d’accès du profil déconnecté. |
| **Oublier le mot de passe ou la phrase secrète** | `nsftp.forgetSecret` | Effacer le secret mémorisé puis le ressaisir à la prochaine connexion. |
| **Oublier la clé d’hôte** | `nsftp.forgetHostKey` | Retirer l’empreinte connue d’un serveur après vérification auprès de l’administrateur. |
| **Supprimer le profil** | `nsftp.removeProfile` | Effacer un profil déconnecté, sans supprimer les données du serveur. |
| **Rechercher des mises à jour** | `nsftp.checkForUpdates` | Vérifier les versions disponibles sur GitHub. |

Les commandes portent le préfixe **nSFTP** dans la palette et les actions adaptées sont accessibles depuis la vue **nSFTP**. Après une coupure, utilisez **Se reconnecter** dans la notification ou reconnectez le profil.

## Sécurité et limites

### Connexions et confidentialité

- Les profils sont enregistrés dans l’état global de l’extension. Ils contiennent les paramètres de connexion et, le cas échéant, le **chemin** de la clé privée. Les secrets mémorisés passent par **SecretStorage**.
- L’empreinte SHA-256 est associée à l’hôte et au port. Si elle change, la connexion est bloquée. Vérifiez le changement auprès de l’administrateur avant d’utiliser **Oublier la clé d’hôte** sur un profil déconnecté ; cette action concerne tous les profils de ce serveur.
- Sur macOS et Linux, l’agent SSH doit être accessible via `SSH_AUTH_SOCK` au lancement de VS Code. Sous Windows, nSFTP peut aussi utiliser l’agent OpenSSH du système.
- Aucune information de connexion SFTP n’est envoyée à GitHub ; les mises à jour nécessitent uniquement un accès HTTPS à GitHub et à ses hôtes de téléchargement.

### Écriture et limites SFTP

- SFTP ne fournit pas de notifications de changement. Utilisez **Actualiser l’Explorateur** ; les modifications des autres clients ne sont pas fusionnées automatiquement.
- Les liens symboliques ne sont pas suivis pendant la navigation ou la suppression. Pour isoler strictement un compte, définissez également ses droits et son périmètre sur le serveur.
- Sur un serveur compatible avec `posix-rename@openssh.com`, nSFTP met à jour un fichier existant via un fichier temporaire voisin et conserve les permissions Unix ordinaires. Cela demande un droit d’écriture dans le dossier. Le propriétaire, les ACL et les liens physiques peuvent changer.
- Sur un serveur SFTP classique, l’écriture est directe et peut être partielle en cas de coupure.
- Les suppressions distantes sont définitives. Le mode lecture seule aide à prévenir les modifications via l’extension, mais ne remplace ni les permissions serveur ni les sauvegardes.

## Développement

Le code TypeScript se trouve dans [`src/`](src/). La compilation produit du JavaScript sans minification. Node.js 22+ et npm sont nécessaires pour développer et produire le VSIX.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
```

Ouvrez le dépôt dans VS Code puis appuyez sur **F5** pour lancer l’hôte de développement. Les tests Linux utilisent `/usr/lib/openssh/sftp-server` (paquet `openssh-sftp-server` sur Ubuntu), une connexion SSH locale et des clés éphémères. Aucun compte distant ni secret GitHub personnel n’est nécessaire. Les tests qui dépendent de ce binaire sont ignorés sur Windows et macOS.

### Publier une version

Le [workflow GitHub Actions](.github/workflows/build-and-release.yml) teste les push et pull requests sur Linux, Windows et macOS. Le job Linux fabrique l’artefact `nsftp-vsix`.

1. Mettez à jour le [changelog](CHANGELOG.md) et lancez `npm version patch --no-git-tag-version` (ou `minor`, `major`) pour modifier le manifeste et le verrou npm.
2. Validez les changements et poussez-les sur `main`.
3. Après validation, GitHub Actions crée le tag `vX.Y.Z` et la release avec le VSIX, `install-nsftp.cjs` et `SHA256SUMS`. Une version déjà publiée reste intacte.

Le workflow peut aussi être relancé manuellement depuis **Actions → Build and release → Run workflow** sur `main`. Il ne publie rien sur le Marketplace.

## Support et licence

- **Signaler un problème ou proposer une amélioration :** [GitHub Issues](https://github.com/Noums75/vscode-nSFTP/issues).
- **Historique des versions :** [CHANGELOG.md](CHANGELOG.md) et [GitHub Releases](https://github.com/Noums75/vscode-nSFTP/releases).

nSFTP est distribué sous [licence propriétaire, tous droits réservés](LICENSE). Les dépendances distribuées dans le VSIX conservent leurs licences respectives.

nSFTP est une réécriture indépendante du fonctionnement de [9xSFTP](https://marketplace.visualstudio.com/items?itemName=9xSFTP.9xsftp).

Découvrez aussi [Colorize Plus](https://github.com/Noums75/vscode-colorize-plus), une extension du même auteur pour visualiser les couleurs dans VS Code, dont nSFTP reprend le principe de publication.

## English quick start

nSFTP mounts remote SFTP folders side by side in VS Code Explorer. Files are loaded on demand, and saving edits the server directly.

1. Download the latest VSIX from [GitHub Releases](https://github.com/Noums75/vscode-nSFTP/releases/latest) and select **Extensions → … → Install from VSIX…**.
2. In Explorer, click **+** under **nSFTP**. Enter the SSH host, port, user and remote root.
3. Choose password, private key or SSH agent, then read-only or read/write access. Verify the SHA-256 host fingerprint with your server administrator before trusting the host.
4. Open files in the mounted folder and save as usual. Use **nSFTP: Refresh Explorer** to see external changes. Remote deletions are permanent; saved passwords optionally use VS Code SecretStorage.

Since 1.1.0, nSFTP checks stable GitHub releases at startup and hourly, verifies the checksum and package identity, and installs updates automatically. Set `nsftp.updates.autoUpdate` to `false` to stop background updates, or run **nSFTP: Check for Updates** manually.

Since 1.0.1, the extension ID is `Noums.nsftp`; disable the legacy extension, recreate your profiles and verify host fingerprints after installing the new VSIX. VS Code 1.85+ is required. The optional standalone installer requires Node.js 22+ and the `code` command on PATH.
