import { BadRequestException } from '@nestjs/common';

export function validateSignature(value: string) {
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value) || value.length > 180000)
    throw new BadRequestException('Draw your signature in the signature box.');
  const image = Buffer.from(value.split(',')[1], 'base64');
  if (image.length < 200 || image.subarray(0,8).toString('hex') !== '89504e470d0a1a0a'
    || image.readUInt32BE(16) < 1 || image.readUInt32BE(20) < 1
    || image.readUInt32BE(16) > 2000 || image.readUInt32BE(20) > 1000)
    throw new BadRequestException('The signature image is invalid. Draw it again.');
  return value;
}
