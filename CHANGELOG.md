# Journal des versions

## 1.0.1

- Définir Noums comme auteur et éditeur (nouvel identifiant `Noums.nsftp`). Les profils et secrets de l’ancienne installation ne sont pas transférés automatiquement.

## 1.0.0

- Ouverture de plusieurs dossiers SFTP dans l’Explorateur de VS Code et édition directe des fichiers.
- Authentification par mot de passe, clé privée ou agent SSH. Vérification des empreintes SHA-256 et mémorisation facultative dans SecretStorage.
- Mode lecture seule, limite par fichier et remplacement atomique des fichiers existants sur les serveurs compatibles.
- Interface en français et en anglais.
- Création automatique du VSIX, de l’installateur et des sommes SHA-256 avec GitHub Actions.
