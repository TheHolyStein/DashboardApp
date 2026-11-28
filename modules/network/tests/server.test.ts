import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  happyHttp: (host) => {
    host.respond('1.1.1.1', { status: 200, data: '' });
    host.respond('9.9.9.9', { status: 200, data: '' });
  },
  viewWrites: [],
});
