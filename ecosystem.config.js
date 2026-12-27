// Réglages de PM2 pour le bot. Lancer : pm2 start ecosystem.config.js
module.exports = {
    apps: [{
        name: 'mawubot',
        script: 'gardien.js', // vérifie le code, lance index.js, revient en arrière si ça casse
        cwd: __dirname,
        exec_mode: 'fork',
        instances: 1,          // jamais deux bots sur les mêmes sessions
        watch: false,          // modifier un fichier ne redémarre rien
        autorestart: true,     // relancé après un arrêt ou un plantage
        restart_delay: 5000,
        max_restarts: 5,       // 5 plantages d'affilée : PM2 abandonne
        min_uptime: 120000,    // arrêté avant 2 minutes : compté comme un plantage
        stop_exit_codes: [78], // le gardien a compté 5 plantages lui-même : ne pas relancer
        kill_timeout: 90000,   // le temps de finir les envois en cours (60 s au plus)
        time: true             // l'heure devant chaque ligne des logs
    }]
};
