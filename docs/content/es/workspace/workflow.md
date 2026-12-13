# Flujos y aprobaciones

Guarda tareas repetitivas como flujos. Necesitas acceso al servidor y permisos de ejecución.

## Empieza con un ejemplo

Crea un flujo para las notas de versión. Recopila cambios, revisa omisiones y solicita confirmación humana. Prueba primero con texto de ejemplo.

Edita el JSON en el formulario. El ejemplo ejecuta Rust Audit y Java Audit antes de esperar aprobación en Human Gate. La acción depende de la configuración del nodo.

![Revisa la definición antes de guardar.](../../../public/screens/es-workflow.png)

## Define las dependencias

Puedes revisar redacción y compatibilidad en paralelo. Espera ambos resultados antes de resumir y añade una aprobación antes de acciones que requieran una decisión humana.

## Sigue la ejecución

Elige el flujo guardado y ejecútalo. Lee los resultados antes de aprobar. Si algo falla, comprueba la entrada y los permisos del primer nodo con error.

Busca el ID en el historial. En `WAITING_APPROVAL`, lee ambas ramas antes de elegir **Approve** o **Reject**. El nombre Merge & Ship por sí solo no confirma que se haya publicado nada.

![Ejemplo de ejecución en espera de aprobación.](../../../public/screens/es-approval.png)
