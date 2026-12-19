import { createApp } from './server.js';
import { bootstrap } from './store.js';

const port = Number(process.env.PORT ?? 3000);

await bootstrap();
createApp().listen(port, () => {
  console.log(`Alcovia tool service listening on http://localhost:${port}`);
});
