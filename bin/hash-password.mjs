// Reads a password from standard input and prints the value for SYSTEM_ADMIN_PASSWORD_HASH.
import { text } from 'node:stream/consumers';
import { hashPassword } from '../server/services/security.js';

console.log(await hashPassword(await text(process.stdin)));
