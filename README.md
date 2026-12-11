# 💞 ¿Cuánto Me Conocés?

Juego de tablero online para jugar **en pareja**, cada uno desde su celu o compu.

## Cómo se juega
1. Uno crea la sala y le manda el link a su pareja.
2. En tu turno tirás el dado y elegís si avanzar o retroceder por la ronda de casillas.
3. Cada color es una temática de pareja:
   - ❤️ **Amor y Romance** · 🍕 **Gustos y Antojos** · 📸 **Nuestra Historia**
   - 🌱 **Sueños y Futuro** · 🧠 **Personalidad** · 🏠 **Convivencia**
4. Al caer en un color, **el juego hace la pregunta** (sobre tu pareja o la relación) y **tu pareja escribe las opciones**: la verdadera y hasta 3 falsas para engañarte. Si la pregunta no aplica, puede cambiarla (hasta 3 veces).
5. Elegís una opción: si acertás, ganás el corazón de ese color.
6. Casillas especiales: 🏁 Salida y 🌈 Comodín (elegís color), 🔁 Tirá de nuevo, 💋 Reto.
7. Gana quien junte primero los corazones acordados (3 a 6).

## Correrlo
```bash
node server.js          # http://localhost:3000  (o PORT=3100 node server.js)
```
Sin dependencias: solo Node 18 o más nuevo. Las salas viven en memoria.

## Subirlo a Render
El `render.yaml` ya está listo: en Render, **New → Blueprint** y elegís este repo.
