import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  happyHttp: (host) => host.respond('opentdb.com', { data: { response_code: 0, results: [] } }),
  // Answering writes only the caller's own row (one per day).
  viewWrites: ['POST /answer'],
});
