Boly's Death Counter



Contador de muertes para streamers con integración para OBS y control remoto para moderadores.



Boly's Death Counter es una aplicación de escritorio desarrollada para facilitar el seguimiento de muertes durante retransmisiones en directo. Incluye un panel de control independiente, un overlay transparente para OBS, atajos globales de teclado y un sistema de control remoto para moderadores.



El proyecto está desarrollado por Boly, uno de los moderadores del canal de Twitch de SupGelo00 (próximamente GeloLives u otro nombre).



Es un proyecto de código abierto y su desarrollo puede continuar con nuevas funcionalidades y mejoras.



Características

Contador independiente: permite sumar, restar, editar y reiniciar el contador.

Overlay para OBS: muestra el contador en una fuente de navegador con fondo transparente.

Sincronización en tiempo real: los cambios se reflejan automáticamente en el overlay.

Atajos globales: permite modificar el contador mientras se está utilizando otra aplicación o jugando.

Personalización: configuración de los elementos visuales, sonidos y atajos.

Historial: registro de las modificaciones realizadas en el contador.

Control remoto: permite que otros usuarios, como moderadores, puedan controlar el contador desde otro ordenador.

Gestión de permisos: el administrador puede establecer los permisos de cada moderador.

Persistencia de datos: el contador, los ajustes y el historial se conservan al cerrar la aplicación.

Idioma



Actualmente, toda la interfaz de la aplicación está en español.



No existe todavía un selector de idioma ni una traducción al inglés. La incorporación de otros idiomas está prevista como una posible mejora para futuras versiones.



Cómo funciona



La aplicación está organizada en varios componentes independientes que trabajan conjuntamente.



Controlador



Es el panel privado que utiliza el streamer. Desde aquí se puede modificar el contador, consultar el historial, configurar los atajos y gestionar el resto de opciones.



Overlay de OBS



Es una página independiente que se añade a OBS mediante una fuente de navegador. Su función es mostrar el contador a los espectadores.



La comunicación se realiza mediante WebSocket, por lo que los cambios se reflejan automáticamente sin necesidad de recargar la fuente.



URL predeterminada:



http://localhost:3000/overlay



Sistema de almacenamiento



Los datos se guardan localmente mediante SQLite.



La aplicación utiliza la siguiente ubicación en Windows:



%APPDATA%/DEATH COUNTER/death-counter.db



En esta base de datos se conservan:



Valor actual del contador.

Historial de operaciones.

Configuración de la aplicación.

Atajos globales.

Preferencias de sonido.



Los datos permanecen guardados aunque se cierre o reinicie el programa.



La base de datos no se sincroniza automáticamente entre ordenadores. El control remoto utiliza la instancia del streamer como fuente central de datos.



Atajos globales



El programa utiliza un sistema de captura global de teclado para poder modificar el contador aunque la ventana esté minimizada o el usuario esté utilizando un videojuego.



Los atajos se pueden configurar desde el menú de personalización.



El motor principal utiliza uiohook-napi y dispone de un sistema alternativo basado en RegisterHotKey de Windows.



El comportamiento de algunas teclas puede variar según la distribución del teclado y las limitaciones de determinados videojuegos.



Control remoto para moderadores



El control remoto permite que varias personas puedan modificar el mismo contador desde diferentes ordenadores.



El streamer puede activar el acceso de moderadores desde el apartado de administración y generar invitaciones individuales mediante tokens.



Cada invitación permite configurar:



Nombre del moderador.

Permisos disponibles.

Fecha de caducidad.

Acceso revocable por el administrador.



El moderador instala la aplicación, introduce el código de invitación y se conecta.



Una vez conectado, sus modificaciones se aplican al contador principal del streamer. El controlador y el overlay de OBS reciben los cambios en tiempo real.



También existe un historial de actividad que permite identificar las acciones realizadas por cada usuario.



Conexión entre ordenadores



La aplicación no incluye un servidor de retransmisión propio ni una infraestructura VPN integrada.



Para conectar ordenadores que se encuentran en redes diferentes, se recomienda utilizar una VPN como Tailscale, ZeroTier, Radmin VPN o Hamachi.



De esta forma, los equipos pueden comunicarse mediante sus direcciones de red virtuales sin necesidad de desarrollar un sistema de retransmisión independiente.



Configuración de OBS

Abre Boly's Death Counter.

Accede a Ajustes → Overlay.

Copia la dirección del overlay.

Abre OBS.

Añade una nueva fuente de tipo Navegador.

Pega la dirección copiada.



Como dimensiones iniciales se recomiendan 600 × 300 píxeles, aunque pueden modificarse según el diseño de la escena.



El fondo del overlay es transparente y la actualización se realiza automáticamente.



Seguridad y privacidad



Se han incorporado diferentes medidas de seguridad tanto en Electron como en el servidor.



Entre ellas:



Aislamiento del contexto de Electron.

Node Integration desactivado.

Comunicación IPC controlada.

Restricción de navegación y permisos.

Validación de las operaciones recibidas.

Overlay de OBS con acceso de solo lectura.

Tokens de invitación aleatorios y almacenados mediante hash.

Caducidad y revocación de invitaciones.

Autenticación mediante desafío HMAC.

Límites de conexiones e intentos de autenticación.

Sistema de permisos por moderador.



El motor de atajos compara las pulsaciones con las combinaciones configuradas y no almacena ni registra las demás teclas.



Nota sobre las conexiones remotas: la comunicación de red no está cifrada. Aunque el sistema de autenticación protege los tokens, se recomienda utilizar una VPN de confianza y no exponer directamente el puerto del servidor a Internet.



Tecnologías utilizadas

Electron

Node.js

JavaScript

HTML y CSS

WebSocket

SQLite (node:sqlite)

uiohook-napi

electron-builder

Historial de versiones

v1.5.3 — Actual



Corrección de un error relacionado con las rutas utilizadas durante el registro de actividad.



v1.5.2

Correcciones relacionadas con los estados de conexión.

Corrección de errores durante la generación de tokens de invitación.

v1.5.1

Corrección de errores de conexión en el sistema de control remoto.

Mejoras en la comunicación entre administrador y moderadores.

v1.5.0

Incorporación del panel de administración.

Incorporación del sistema de moderadores.

Generación de invitaciones mediante tokens.

Gestión de conexiones y permisos.

Posibilidad de controlar el contador desde otros ordenadores.

v1.4.0 – v1.4.7

Incorporación de la integración con OBS.

Mejoras en el overlay.

Correcciones y ajustes de funcionamiento durante las siguientes versiones.

v1.3.2

Nueva ronda de correcciones en el sistema de atajos globales.

v1.3.0

Implementación del motor de atajos globales.

El contador ya podía modificarse desde otras aplicaciones y videojuegos.

v1.2.3

Corrección del sistema de atajos introducido anteriormente.

Solución de problemas que impedían su funcionamiento correcto.

v1.2.0

Incorporación del menú de personalización.

Primera implementación de la configuración de atajos globales, todavía con problemas importantes de funcionamiento.

v1.1.1 – v1.1.5

Diferentes correcciones de errores.

Ajustes de funcionamiento y estabilidad.

Mejoras sobre las funciones introducidas en la versión anterior.

v1.1.0

Incorporación de animaciones.

Incorporación de efectos de sonido.

Mejoras visuales en el contador y sus interacciones.

v1.0.1

Primera ronda de correcciones de errores de la versión inicial.

v1.0.0

Primera versión funcional del contador.

Implementación de las operaciones básicas para sumar y restar muertes.

Desarrollo



Para ejecutar el proyecto desde el código fuente se necesita:



Windows 10 u 11 recomendado.

Node.js 22 LTS o superior.

Python y herramientas de compilación de C++ de Visual Studio para reconstruir dependencias nativas cuando sea necesario.



Instalar dependencias:



bash

npm install





Iniciar la aplicación:



bash

npm start





Ejecutar las pruebas:



bash

npm test





Generar el ejecutable portable para Windows:



bash

npm run dist





El archivo generado se encontrará en la carpeta dist/.



Próximas mejoras



El desarrollo puede continuar con nuevas actualizaciones.



Entre las mejoras que se contemplan para futuras versiones están:



Optimización del tiempo de arranque de la aplicación.

Mejoras adicionales en el rendimiento y consumo de recursos.

Incorporación de traducciones y selección de idioma.

Posibles mejoras de personalización y experiencia de usuario.



Estas mejoras no tienen una fecha de publicación establecida.



Licencia



Este proyecto se distribuye bajo la licencia MIT.



El código fuente es público y puede consultarse, estudiarse y modificarse respetando los términos de dicha licencia.



Desarrollado por Boly.



Proyecto independiente creado por uno de los moderadores de la comunidad de SupGelo00.

