# Rapport de tests front

**Projet :** projet-5-cda_developpement-frontEnd-app
**Périmètre :** pages « Créer un utilisateur » (`admin-create-user.vue`) et « Se connecter » (`login.vue`)
**Outils :** Vitest 5, @vue/test-utils, jsdom
**Fichiers de tests :** `src/tests/testCreateUser.spec.ts`, `src/tests/testLogin.spec.ts`
**Commande :** `npm run test:run`

## 1. Résultat global

| Indicateur | Valeur |
|---|---|
| Fichiers de tests | 2 (+ `test.spec.ts` de démarrage) |
| Tests exécutés et **passés** | **129** (130 avec `test.spec.ts`) |
| Tests en échec | **0** |
| Tests à écrire (`it.todo`) | 13 |
| Vérification des types (`vue-tsc --build`) | Aucune erreur |

## 2. Méthode et limites

- L'API est **simulée** (`vi.mock` sur `useApi`) : aucun serveur n'est nécessaire. Les tests vérifient ce que **le front envoie** et **comment il réagit** à une réponse donnée (succès, 400, 401, 403, 409, 500, réseau).
- Ils ne prouvent donc **pas** le comportement du vrai serveur (hachage en base, droits par rôle, contenu réel des réponses JSON). Ces points sont listés au §5.
- Chaque test suit le schéma **Arrange / Act / Assert** : préparation du formulaire, action (saisie, clic, envoi), vérification.
- La capture du tableau des cas s'arrêtait à AUTH-04. Les cas suivants restent à ajouter.

## 3. Page « Créer un utilisateur » : cas du tableau

| ID | Objectif | Déroulé | Résultat obtenu | Tests |
|---|---|---|---|---|
| **USR-01** | Créer un compte avec un seul rôle valide | Formulaire valide rempli, un rôle choisi (employé, manager ou RH), envoi. | Un seul `POST /api/users` avec `roles: ['ROLE_…']`. Message « Le compte a bien été créé. », formulaire vidé, aucune erreur résiduelle. IRI du responsable envoyé. Espaces autour du prénom, du nom et de l'e-mail nettoyés. | 7 ✅ |
| **USR-02** | Empêcher un compte à deux rôles | On coche un rôle puis un autre, on envoie, puis on simule un 400. | Les rôles sont des boutons radio : un seul est coché, le second remplace le premier. Le corps envoyé contient un seul rôle. Le 400 affiche « Certaines informations sont invalides ». | 4 ✅ |
| **USR-03** | Refuser un rôle inconnu | Envoi sans rôle, avec `ROLE_ADMIN` forcé dans l'état, puis avec un 400 simulé. | Envoi bloqué avec « Sélectionnez un rôle. », aucun appel API. L'erreur disparaît quand on choisit un rôle. Le 400 affiche le message de validation. | 4 ✅ |
| **USR-04** | Refuser un compte sans e-mail | Envoi avec e-mail vide, puis avec des espaces seulement, puis clic sur le lien du résumé. | Envoi bloqué avec « Saisissez l'adresse e-mail. » dans le résumé et sous le champ. « 1 erreur à corriger » reçoit le focus. Le lien du résumé donne le focus au champ e-mail. | 4 ✅ |
| **USR-05** | Refuser un e-mail mal formé | 9 formats invalides, 1 e-mail de 106 caractères, 4 formats valides. | Chaque format invalide est refusé avec le bon message et `aria-invalid="true"`, sans appel API. 106 caractères : « 100 caractères… actuellement 106 ». Les 4 formats valides sont acceptés. | 14 ✅ |
| **USR-06** | Gérer un e-mail déjà utilisé | L'API simulée répond 409 ; on change la casse de l'e-mail, puis on le remplace. | Alerte « Cette adresse e-mail est déjà utilisée… », erreur sous le champ et dans le résumé. Formulaire conservé. Comparaison insensible à la casse. Avec un nouvel e-mail, le 2ᵉ envoi réussit et l'erreur disparaît. | 4 ✅ |
| **USR-07** | Le mot de passe part vers l'API pour être haché | Envoi valide, inspection du corps de la requête. | Le corps contient `plainPassword`, sans clé `password` ni confirmation, et sans `trim` du mot de passe. Le hachage lui-même reste à tester côté back. | 3 ✅ |
| **USR-08** | Le mot de passe n'est jamais affiché | L'API simulée renvoie un mot de passe dans sa réponse ; test du masquage. | Ni le clair ni le hash n'apparaissent dans la page. Champs vidés après succès. Type `password` par défaut, `text` seulement après clic, et retour en masqué après la création. | 4 ✅ |
| **USR-09** | Réagir à un refus d'accès | L'API simulée répond 401 ou 403. | Aucun message de succès. « Une erreur est survenue… » s'affiche et la saisie est conservée. Le contrôle d'accès réel reste à tester côté back. | 3 ✅ |
| **USR-14** | Contrôler le responsable désigné | Liste des responsables, IRI inconnu forcé, « Aucun responsable », 400 simulé. | Liste : « Aucun responsable », « users11 example11 », « Marie Manager ». IRI forgé refusé avec « Sélectionnez un responsable présent dans la liste. ». Sans responsable : `manager: null`. Le 400 affiche le message de validation. | 4 ✅ |

## 4. Page « Créer un utilisateur » : tests complémentaires

| Thème | Ce qui est vérifié | Tests |
|---|---|---|
| **Prénom et nom** | Refus : vide, moins de 3 ou plus de 50 caractères, chiffres, caractères spéciaux, doubles tirets. Acceptés : accents, tirets, espaces, apostrophes, bornes 3 et 50. | 14 ✅ |
| **Mot de passe** | Refus : trop court, sans minuscule, sans majuscule, sans chiffre, sans caractère spécial, plus de 128 caractères, confirmation différente ou vide. La liste des règles passe de « à compléter » à « validé ». | 9 ✅ |
| **Affichage des erreurs** | Formulaire vide : 6 erreurs. Erreur affichée après 1,5 s de pause, ou tout de suite au `blur` avec annonce au lecteur d'écran. Résumé absent avant le 1ᵉʳ envoi. Message de succès effacé à la ressaisie. | 6 ✅ |
| **Erreurs de l'API** | Serveur injoignable, erreur 500, envoi réussi après une erreur. | 3 ✅ |
| **Double envoi** | Un seul appel API, bouton désactivé avec « Création en cours… », puis réactivé. | 1 ✅ |

## 5. Page « Se connecter » : cas du tableau

| ID | Objectif | Déroulé | Résultat obtenu | Tests |
|---|---|---|---|---|
| **AUTH-01** | Connexion avec des identifiants valides | E-mail et mot de passe valides saisis ; l'API simulée renvoie un jeton. | `POST /api/login_check` reçoit les identifiants. Jeton stocké dans `localStorage`, redirection vers `/`, aucune erreur. E-mail nettoyé, mot de passe non modifié. Mot de passe simple envoyé tel quel (l'API juge). | 6 ✅ |
| **AUTH-02** | Compte désactivé | L'API simulée répond 401, puis 403. | Aucun jeton stocké, aucune redirection. Le 401 donne le message générique, sans le mot « désactivé ». Le 403 donne le message de repli. Un ancien jeton n'est pas touché par le composant. | 5 ✅ |
| **AUTH-03** | Mauvais mot de passe | L'API simulée répond 401. | « Adresse e-mail ou mot de passe incorrect. », sans jeton ni redirection. Saisie conservée, bouton réactivé. Message effacé dès qu'on modifie un champ. Une 2ᵉ tentative correcte réussit. | 6 ✅ |
| **AUTH-04** | E-mail inconnu | L'API simulée répond 401 pour un e-mail inconnu, puis pour un mauvais mot de passe. | Message **identique** dans les deux cas (ne révèle pas si l'e-mail existe). Aucun jeton, aucune redirection. L'e-mail inconnu est bien transmis à l'API. | 4 ✅ |

## 6. Page « Se connecter » : tests complémentaires

| Thème | Ce qui est vérifié | Tests |
|---|---|---|
| **Validation** | Formulaire vide : 2 erreurs. Refus : e-mail sans `@`, avec espace, sans extension, points consécutifs, plus de 100 caractères ; mot de passe de plus de 128 caractères. Focus sur le résumé, liens du résumé vers le bon champ. | 12 ✅ |
| **Erreurs progressives** | Erreur après 1,5 s, ou au `blur`. Erreur effacée quand la saisie devient valide. | 4 ✅ |
| **Autres réponses de l'API** | 400, 500 et serveur injoignable : message adapté, sans jeton ni redirection. | 3 ✅ |
| **Comportements du formulaire** | Double envoi bloqué, mot de passe masqué avec bouton, attributs `autocomplete`, étiquettes reliées aux champs, jeton jamais affiché. | 5 ✅ |

## 7. Cas non testables depuis ce front (13 `it.todo`)

| ID | Raison | À tester |
|---|---|---|
| USR-07 | Le hachage est fait par l'API | Back : la colonne `password` contient une empreinte, jamais le clair |
| USR-08 | Contenu réel de la réponse de l'API | Back : `POST` et `GET /api/users` sans `password` ni `plainPassword` |
| USR-09 | Droits réels | Back : 403 pour `ROLE_EMPLOYEE`, rien créé en base |
| USR-09 (route) | Pas de garde de route sur `/admin/create/new_User` | Front : à écrire quand le garde existera |
| USR-10 | Pas de vue de modification de rôle | Back : 403 pour un manager |
| USR-11 | Pas de vue de désactivation | Back : 403 pour un RH |
| USR-12, 13 | Vue « Gestion des comptes » inexistante | Front + back |
| USR-14 | Règle métier côté serveur | Back : 400/422 si le manager n'a pas `ROLE_MANAGER` |
| USR-15 | Le compte n'a pas d'id à sa création | Back |
| USR-16 | Vue « Demandes de tous les salariés » à tester | Front + back |
| USR-17, 18 | Vue de gestion des comptes inexistante | Front + back |

## 8. Points d'attention relevés

- **Aucun garde de route** : `/admin/create/new_User` est ouverte à tout utilisateur. Seule l'API empêche un salarié de créer un compte.
- **Compte désactivé** : le front ne sait pas qu'un compte est désactivé. Il affiche le message générique pour un 401 et un message de repli pour un 403. Le comportement réel dépend de l'API.
- **Tests E2E** : pour couvrir le vrai parcours (vrai 409, vrai 403, compte désactivé réel), il faudra des tests de bout en bout (Playwright ou Cypress) avec l'API et une base de test.

## 9. Lancer les tests

```bash
npm run test:run     # une exécution
npm test             # mode watch
npx vitest run --reporter=verbose   # détail test par test
```
