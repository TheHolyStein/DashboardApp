import { runServerContractSuite } from '@dash/module-kit/testing';
import { createServer } from '../server/index.js';
import { nullSys } from '../server/sys.js';

// The suite runs against the module with the null system layer: no DNS, sockets or router access.
const server = createServer(nullSys);

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  happyHttp: (host) => {
    host.respond('1.1.1.1', { status: 200, data: '' });
    host.respond('9.9.9.9', { status: 200, data: '' });
  },
  viewWrites: [],
});
