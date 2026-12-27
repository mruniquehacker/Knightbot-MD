# MawuLabs Bot : règles de travail

Objectif : qu'une fonction n'en casse plus jamais une autre sans prévenir.

- Un réglage ne coupe QUE ce que son nom annonce. Ce que le bot reçoit (statuts, messages, vues uniques) est stocké à part, et chaque fonction s'en sert sans dépendre du réglage d'une autre.
- Aucun échec silencieux : si une action est impossible, le bot dit la vraie raison en mots simples.
- Le bot ne dit « fait » qu'après vérification.
- Rien d'important seulement en mémoire : tout survit à un redémarrage.
- Chaque bug signalé par l'utilisateur devient d'abord un test qui échoue, puis on corrige.
- Avant de finir une tâche, dire à l'utilisateur quelles autres fonctions elle touche.
- Choix (`lib/choix.js`) : pour ce qui est sans risque (chanson, vidéo, TikTok), le bot envoie le meilleur résultat et se tait. Il ne pose une question sur le résultat qu'avant de publier, supprimer ou bloquer. « Pas le bon » en réponse envoie le suivant.
- Musique et vidéo : un seul message, la chanson (un audio normal) ou la vidéo. Rien trouvé ou en panne : une ligne, dans ma discussion avec moi-même seulement.
- Aucune action automatique visible par les autres sans que l'utilisateur l'ait demandée.
