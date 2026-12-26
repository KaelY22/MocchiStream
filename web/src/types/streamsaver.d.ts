declare module 'streamsaver' {
  interface StreamSaver {
    mitm: string;
    writableStreamSupported: boolean;
    createWriteStream(filename: string, size?: number): WritableStream<Uint8Array>;
  }
  const streamSaver: StreamSaver;
  export default streamSaver;
}
