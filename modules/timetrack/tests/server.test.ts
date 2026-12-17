import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  // happyHttp: (host) => host.respond('api.example.com', { data: { ... } }),
  
});
