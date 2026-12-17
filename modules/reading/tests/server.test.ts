import { loadFixture, runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';

const moduleDir = import.meta.dirname + '/..';
runServerContractSuite(server, {
  moduleDir,
  happyHttp: (host) => {
    host.respond('openlibrary.org/isbn/', { data: loadFixture(moduleDir, 'isbn') });
    host.respond('openlibrary.org/authors/', { data: loadFixture(moduleDir, 'author') });
  },
});
