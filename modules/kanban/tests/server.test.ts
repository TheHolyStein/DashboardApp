import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

// No `queryPrivacy`: cards are household-wide by design (dated.items visibility is household), see tests/boards.test.ts.
runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
});
