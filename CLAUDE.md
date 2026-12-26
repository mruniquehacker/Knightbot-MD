# MawuLabs Bot : règles de travail

Objectif : qu'une fonction n'en casse plus jamais une autre sans prévenir.

- Un réglage ne coupe QUE ce que son nom annonce. Ce que le bot reçoit (statuts, messages, vues uniques) est stocké à part, et chaque fonction s'en sert sans dépendre du réglage d'une autre.
- Aucun échec silencieux : si une action est impossible, le bot dit la vraie raison en mots simples.
- Le bot ne dit « fait » qu'après vérification.
- Rien d'important seulement en mémoire : tout survit à un redémarrage.
- Chaque bug signalé par l'utilisateur devient d'abord un test qui échoue, puis on corrige.
- Avant de finir une tâche, dire à l'utilisateur quelles autres fonctions elle touche.
- Aucune action automatique visible par les autres sans que l'utilisateur l'ait demandée.
