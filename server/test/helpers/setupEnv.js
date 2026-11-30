// Loaded through `node --import` so NODE_ENV is set before any server module
// reads the environment. Windows cmd cannot prefix a command with a variable
// assignment, so `NODE_ENV=test node ...` is not portable.
process.env.NODE_ENV = 'test';
