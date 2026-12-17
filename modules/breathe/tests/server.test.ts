import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  viewWrites: ['POST /sessions'], // the caller's own session log, keyed by req.user.id
});
