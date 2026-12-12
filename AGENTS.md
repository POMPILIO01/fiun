# Reglas del proyecto

## Contexto de la aplicación

- **Fiun** es una aplicación de mensajería pensada para **Android** (empaquetada con Capacitor) y para **Windows/escritorio** usando el mismo código base de React + Vite.
- El diseño debe ser **responsive/adaptable**: móvil primero para Android y con una composición cuidada para pantallas de escritorio.
- **Alcance actual:** construir y pulir únicamente la **pantalla principal** de la app. No trabajar todavía en el login ni en pantallas secundarias, salvo que se pida explícitamente.
- El modo de desarrollo usa `DEV_MODE` para mostrar un usuario y datos ficticios sin necesidad de iniciar sesión. No eliminar ese flujo de prueba.

## Verificación obligatoria con navegador después de cada cambio

Después de cualquier modificación de código en este proyecto (JSX, JS, CSS, HTML o configuración), es **obligatorio** completar este flujo antes de responder al usuario:

1. **Levantar la app si no está corriendo.** Comprobar si el servidor de Vite ya está activo; si no lo está, ejecutar:
   ```bash
   npm run dev -- --host 127.0.0.1 --port 5173
   ```
   Si el puerto ya está ocupado por este mismo proyecto, reutilizar ese servidor y no iniciar otro.
2. **Abrir el navegador con Playwright en modo visible**, sin headless. Si la herramienta expone la opción `headless`, usar `headless: false`.
3. **Probar la pantalla o función modificada** de forma real: navegar, hacer clic, escribir, enviar formularios y comprobar el resultado esperado. Si el cambio afecta al diseño, revisar como mínimo:
   - **Móvil Android:** 390x844.
   - **Escritorio:** 1440x900.
4. **Revisar la consola del navegador.** No debe haber errores de JavaScript, excepciones, errores de red ni warnings nuevos relevantes.
5. **Revisar el resultado visual**: comprobar que no haya textos cortados de forma fea, elementos amontonados, desbordes horizontales ni zonas táctiles demasiado pequeñas en Android.
6. **Corregir cualquier fallo** encontrado y repetir la verificación hasta que todo funcione.
7. **Ejecutar también las comprobaciones del proyecto** cuando corresponda:
   ```bash
   npm run lint
   npm run build
   ```
8. Solo después de completar todo lo anterior, responder al usuario e indicar brevemente qué se probó.

> Esta regla es obligatoria incluso para cambios pequeños de estilos. No se debe responder indicando que algo está listo sin haberlo abierto y probado en el navegador.
