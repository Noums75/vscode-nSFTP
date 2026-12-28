<p align="center"><img src="assets/icon.png" alt="nSFTP" width="100"></p>

# nSFTP pour Visual Studio Code

[![Tests et VSIX](https://github.com/Noums75/vscode-nSFTP/actions/workflows/build-and-release.yml/badge.svg)](https://github.com/Noums75/vscode-nSFTP/actions/workflows/build-and-release.yml)
[![Dernière version](https://img.shields.io/github/v/release/Noums75/vscode-nSFTP)](https://github.com/Noums75/vscode-nSFTP/releases/latest)

Ouvrez plusieurs serveurs SFTP côte à côte dans l’Explorateur de VS Code. Les fichiers sont chargés à la demande. **Ctrl+S** ou **⌘S** enregistre le fichier directement sur le serveur. L’interface suit la langue de VS Code, en français ou en anglais.

[**Télécharger la dernière version**](https://github.com/Noums75/vscode-nSFTP/releases/latest) · [Code TypeScript](https://github.com/Noums75/vscode-nSFTP/tree/main/src) · [English quick start](#english-quick-start)

## Installer ou mettre à jour

**Changement d’éditeur (1.0.1) :** nSFTP devient `Noums.nsftp` au lieu de `Noums75.nsftp`. VS Code le considère comme une nouvelle extension. Enregistrez vos modifications, déconnectez vos sessions et notez les paramètres de vos profils avant de désactiver l’ancienne extension et d’installer le nouveau VSIX. Les profils, empreintes SSH et secrets enregistrés dans l’ancien espace de stockage ne sont pas transférés automatiquement : recréez vos profils, vérifiez de nouveau les empreintes avec l’administrateur et saisissez vos secrets. Ne laissez pas les deux extensions actives en même temps. Supprimez l’ancienne seulement après avoir vérifié que la nouvelle fonctionne.

1. Téléchargez le fichier `nsftp-X.Y.Z.vsix` dans les [Releases GitHub](https://github.com/Noums75/vscode-nSFTP/releases/latest).
2. Dans VS Code **1.85 ou plus récent** sur Windows, macOS ou Linux, ouvrez **Extensions → … → Installer à partir d’un VSIX…**.
3. Sélectionnez le fichier puis rechargez la fenêtre si VS Code le demande.

Vous pouvez aussi télécharger `install-nsftp.cjs` depuis la même release et lancer `node install-nsftp.cjs`. Cet installateur autonome demande Node.js 22 ou plus récent et la commande `code` dans le PATH. Il récupère la dernière version stable depuis GitHub, vérifie le VSIX avec `SHA256SUMS`, lance la commande d’installation de VS Code puis retire les fichiers temporaires. Relancez-le pour mettre à jour l’extension.

## Première connexion

1. Dans l’Explorateur, développez **nSFTP** et cliquez sur **+**. Vous pouvez aussi chercher **nSFTP : Nouveau profil** dans la palette de commandes.
2. Saisissez l’hôte, le port SSH (22 par défaut), l’utilisateur et le dossier distant, par exemple `/srv/site`.
3. Choisissez un mot de passe, une clé privée locale ou l’agent SSH. Sélectionnez le mode **Lecture seule** pour consulter un serveur sans risquer de modifier ses fichiers. Donnez un nom au profil.
4. Si nécessaire, saisissez le mot de passe ou la phrase secrète de la clé. Vous pouvez l’utiliser une seule fois ou demander à VS Code de le mémoriser après une connexion réussie.
5. Comparez l’empreinte SHA-256 affichée à celle communiquée par l’administrateur du serveur avant de l’approuver.
6. Ouvrez le dossier **SFTP · nom du profil** dans l’Explorateur. Vous pouvez créer, modifier, déplacer, renommer et supprimer des fichiers et dossiers selon vos droits.

VS Code peut redémarrer les extensions lors d’un changement d’espace de travail. nSFTP tente alors de rétablir les sessions que vous venez d’ouvrir. Un secret utilisé une seule fois peut être redemandé.

## Gérer les serveurs

| Action | Dans la vue nSFTP |
| --- | --- |
| Connecter un autre serveur | Utilisez **+** ou l’icône de connexion d’un profil existant. |
| Voir les changements réalisés ailleurs | Cliquez sur **Actualiser l’Explorateur**. SFTP ne fournit pas de notifications de changement. |
| Reprendre après une coupure | Cliquez sur **Se reconnecter** dans la notification ou reconnectez le profil. |
| Changer le mode d’accès | Déconnectez le profil puis faites un clic droit et choisissez **Basculer le mode lecture seule**. |
| Changer de mot de passe | Clic droit → **Oublier le mot de passe ou la phrase secrète**, puis reconnectez-vous. |
| Retirer un dossier | Enregistrez les modifications en cours puis cliquez sur **Se déconnecter**. Le profil reste disponible. |
| Effacer un profil | Déconnectez-le puis choisissez **Supprimer le profil**. Les données du serveur restent intactes. |

Les paramètres utilisateur `nsftp.remoteRoot` (par défaut `/`) et `nsftp.maxFileSizeMB` (32 Mio par défaut, de 1 à 512) règlent le dossier proposé aux nouveaux profils et la limite par fichier en lecture et en écriture. Reconnectez le profil après avoir changé la limite.

## Sécurité et limites

- Les profils sont enregistrés dans l’état global de l’extension. Ils contiennent les paramètres de connexion et, le cas échéant, le **chemin** de la clé. Les secrets mémorisés passent par **SecretStorage**. Aucun fichier de configuration avec mot de passe n’est créé dans le projet.
- L’empreinte est associée à l’hôte et au port. Si elle change, la connexion est bloquée. Vérifiez le changement auprès de l’administrateur avant d’utiliser **Oublier la clé d’hôte** sur un profil déconnecté. Cette action concerne tous les profils de ce serveur.
- Sur macOS et Linux, l’agent SSH doit être accessible via `SSH_AUTH_SOCK` au lancement de VS Code. Sous Windows, nSFTP peut aussi utiliser l’agent OpenSSH du système.
- Les liens symboliques ne sont pas suivis pendant la navigation ou la suppression. Pour isoler strictement un compte, définissez également ses droits et son périmètre sur le serveur.
- Sur un serveur compatible avec `posix-rename@openssh.com`, nSFTP met à jour un fichier existant via un fichier temporaire voisin et conserve les permissions Unix ordinaires. Cela demande un droit d’écriture dans le dossier. Le propriétaire, les ACL et les liens physiques peuvent changer. Sur un serveur SFTP classique, l’écriture est directe et peut être partielle en cas de coupure.
- Les suppressions distantes sont définitives. Les changements effectués par d’autres clients ne sont pas fusionnés automatiquement. Gardez une sauvegarde des fichiers importants.

## Développement

Le code TypeScript lisible se trouve dans [src/](https://github.com/Noums75/vscode-nSFTP/tree/main/src). La compilation produit du JavaScript sans minification. Node.js 22 ou plus récent et npm sont nécessaires pour développer et créer le VSIX.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
```

Ouvrez le dépôt dans VS Code puis appuyez sur **F5** pour lancer l’hôte de développement. Les tests Linux utilisent `/usr/lib/openssh/sftp-server` (paquet `openssh-sftp-server` sur Ubuntu), une connexion SSH sur la boucle locale et des clés éphémères. Aucun compte distant ni secret GitHub personnel n’est nécessaire. Les tests qui dépendent de ce binaire sont ignorés sur Windows et macOS.

### Publier une version

Le [workflow GitHub Actions](https://github.com/Noums75/vscode-nSFTP/blob/main/.github/workflows/build-and-release.yml) teste chaque push et pull request sur Linux, Windows et macOS. Le job Linux fabrique l’artefact téléchargeable `nsftp-vsix`.

1. Mettez à jour `CHANGELOG.md` et lancez `npm version patch --no-git-tag-version` (ou `minor`, `major`) pour modifier ensemble le manifeste et le verrou npm.
2. Validez les changements et poussez-les sur `main`.
3. Une fois les tests réussis, GitHub Actions crée le tag `vX.Y.Z` et la release avec le VSIX, `install-nsftp.cjs` et `SHA256SUMS`. Une version déjà publiée reste intacte.

Le workflow peut aussi être lancé manuellement depuis **Actions → Build and release → Run workflow** sur `main`. Il ne publie rien sur le Marketplace.

## English quick start

Download the VSIX from [GitHub Releases](https://github.com/Noums75/vscode-nSFTP/releases/latest), then choose **Extensions → … → Install from VSIX…**. In Explorer, click **+** under **nSFTP**. Enter the SSH host, port, user and remote root. Choose password, private key or SSH agent, then select read-only or read/write access. Verify the SHA-256 fingerprint with your server administrator before trusting the host.

Open files in the mounted folder and save as usual. Saving changes the server immediately. Use **nSFTP: Refresh Explorer** to see external changes. Remote deletions are permanent. Password storage is optional and uses VS Code SecretStorage.

---

nSFTP est une réécriture indépendante du fonctionnement de [9xSFTP](https://marketplace.visualstudio.com/items?itemName=9xSFTP.9xsftp). La publication reprend le principe de [Colorize Plus](https://github.com/Noums75/vscode-colorize-plus).
