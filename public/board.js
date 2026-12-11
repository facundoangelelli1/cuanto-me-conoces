// Datos compartidos entre servidor y navegador: temáticas (colores) y tablero.
(function (root) {
  const CATS = [
    { id: 0, name: 'Amor y Romance',     short: 'Amor',      color: '#f43f5e', icon: '❤️' },
    { id: 1, name: 'Gustos y Antojos',   short: 'Gustos',    color: '#fb923c', icon: '🍕' },
    { id: 2, name: 'Nuestra Historia',   short: 'Historia',  color: '#facc15', icon: '📸' },
    { id: 3, name: 'Sueños y Futuro',    short: 'Futuro',    color: '#22c55e', icon: '🌱' },
    { id: 4, name: 'Personalidad',       short: 'Personal',  color: '#38bdf8', icon: '🧠' },
    { id: 5, name: 'Convivencia',        short: 'Casa',      color: '#a855f7', icon: '🏠' },
  ];

  // 30 casillas en ronda: salida, comodines, retos, "tirá de nuevo" y 24 de color.
  const N = 30;
  const SPECIAL = { 0: 'start', 5: 'dare', 10: 'wild', 15: 'again', 20: 'wild', 25: 'dare' };
  const SEQ = [0, 3, 1, 4, 2, 5, 3, 0, 4, 1, 5, 2, 1, 4, 0, 5, 3, 2, 4, 1, 2, 5, 0, 3];
  const BOARD = [];
  let k = 0;
  for (let i = 0; i < N; i++) {
    if (SPECIAL[i]) BOARD.push({ i, type: SPECIAL[i] });
    else BOARD.push({ i, type: 'cat', cat: SEQ[k++] });
  }

  const api = { CATS, BOARD, N };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GAME = api;
})(this);
