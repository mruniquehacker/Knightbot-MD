# MawuLabs Bot : règles de travail

Objectif : qu'une fonction n'en casse plus jamais une autre sans prévenir.

- Un réglage ne coupe QUE ce que son nom annonce. Ce que le bot reçoit (statuts, messages, vues uniques) est stocké à part, et chaque fonction s'en sert sans dépendre du réglage d'une autre.
- Aucun échec silencieux : si une action est impossible, le bot dit la vraie raison en mots simples.
- Le bot ne dit « fait » qu'après vérification.
- Rien d'important seulement en mémoire : tout survit à un redémarrage.
- Chaque bug signalé par l'utilisateur devient d'abord un test qui échoue, puis on corrige.
- Avant de finir une tâche, dire à l'utilisateur quelles autres fonctions elle touche.
- Choix (`lib/choix.js`) : pour ce qui est sans risque (chanson, vidéo, TikTok), le bot envoie le meilleur résultat et se tait. Il ne pose une question sur le résultat qu'avant de publier, supprimer ou bloquer. « Pas le bon » en réponse envoie le suivant.
- Musique et vidéo : un seul message, la chanson (un audio normal) ou la vidéo. Ni liste, ni question. Rien trouvé ou en panne : une ligne, dans ma discussion avec moi-même seulement.
  - Chaque résultat a une note (`lib/notes.js`). Aucun critère n'élimine : live, remix, longue durée ou absence du catalogue baissent la note. Le meilleur part dès que le titre ou l'artiste ressemble à la demande.
  - Aucune demande n'est refusée : elle attend son tour avec ⏳ (`lib/file.js`). Un fichier trop lourd perd en qualité, il n'est pas refusé.
  - YouTube en vrai : jamais dans les tests, jamais sans l'accord de l'utilisateur.
- Statuts (`lib/langageStatuts.js`) : « mon/mes » = les miens, « de X » = ceux de X, « à X » ou « avec X » = la personne qui reçoit. Dans le doute, rien ne part. Les miens sont gardés à part (genre `mine`), jamais mélangés à ceux des autres.
- Aucun nouveau format de message n'est validé tant qu'il n'est pas arrivé, visible, sur un AUTRE téléphone.
- Aucune action automatique visible par les autres sans que l'utilisateur l'ait demandée.
