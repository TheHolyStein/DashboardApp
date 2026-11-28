import { runServerContractSuite, loadFixture } from '@dash/module-kit/testing';
import server from '../server/index.js';

const moduleDir = import.meta.dirname + '/..';
runServerContractSuite(server, {
  moduleDir,
  happyHttp: (host) => {
    host.respond('/search/repositories', { data: loadFixture(moduleDir, 'search') });
    host.respond('/readme', { data: 'readme' });
  },
});
