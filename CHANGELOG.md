# Journal des versions

## 1.1.0

- Mises à jour GitHub activées par défaut au démarrage puis toutes les heures. Décochez `nsftp.updates.autoUpdate` pour les désactiver.
- Vérification de la somme SHA-256, de l’éditeur, du nom et de la version du VSIX avant installation automatique.
- Activation ciblée de la case **Auto Update** de VS Code sur les installations VSIX compatibles.
- Nouvelle commande **nSFTP : Rechercher des mises à jour** et rechargement de la fenêtre au moment de votre choix.

## 1.0.1

- Définir Noums comme auteur et éditeur (nouvel identifiant `Noums.nsftp`). Les profils et secrets de l’ancienne installation ne sont pas transférés automatiquement.

## 1.0.0

- Ouverture de plusieurs dossiers SFTP dans l’Explorateur de VS Code et édition directe des fichiers.
- Authentification par mot de passe, clé privée ou agent SSH. Vérification des empreintes SHA-256 et mémorisation facultative dans SecretStorage.
- Mode lecture seule, limite par fichier et remplacement atomique des fichiers existants sur les serveurs compatibles.
- Interface en français et en anglais.
- Création automatique du VSIX, de l’installateur et des sommes SHA-256 avec GitHub Actions.
