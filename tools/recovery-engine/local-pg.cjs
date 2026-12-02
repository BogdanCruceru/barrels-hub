"use strict";

const { Duplex } = require("node:stream");
const relay = [
  "const net=require('node:net');",
  "const host=process.argv[1];",
  "if(!['source-db','restore-db'].includes(host))process.exit(2);",
  "const socket=net.createConnection({host,port:5432});",
  "socket.on('error',()=>process.exit(1));",
  "socket.on('close',()=>process.exit());",
  "process.stdin.pipe(socket);socket.pipe(process.stdout);",
].join("");

/** Reuses the local Docker pipe from the v22/v23 isolated rehearsals. */
class LocalPgPipe extends Duplex {
  constructor(spawnRelay) { super(); this.spawnRelay = spawnRelay; }
  setNoDelay() { return this; }
  setKeepAlive() { return this; }
  ref() { return this; }
  unref() { return this; }
  connect() {
    const child = this.child = this.spawnRelay(relay);
    child.once("spawn", () => this.emit("connect"));
    child.once("error", () => this.destroy(Error("LAB_PG_RELAY")));
    child.once("close", () => this.destroy());
    child.stdout.on("data", bytes => { if (!this.push(bytes)) child.stdout.pause(); });
    child.stdout.once("end", () => this.push(null));
    child.stdin.once("error", () => this.destroy());
    return this;
  }
  _read() { this.child?.stdout.resume(); }
  _write(bytes, encoding, callback) {
    if (!this.child || this.child.stdin.destroyed) return callback(Error("LAB_PG_RELAY_CLOSED"));
    this.child.stdin.write(bytes, encoding, callback);
  }
  _final(callback) { this.child?.stdin.end(); callback(); }
  _destroy(error, callback) {
    this.child?.stdin.destroy();
    this.child?.stdout.destroy();
    if (this.child && this.child.exitCode === null) this.child.kill();
    callback(error);
  }
}
module.exports = { LocalPgPipe };
