import { createApp } from './server.js';
import { reset } from './store.js';

const port = Number(process.env.PORT ?? 3000);

await reset();
createApp().listen(port, () => {
  console.log(`Alcovia tool service listening on http://localhost:${port}`);
});
