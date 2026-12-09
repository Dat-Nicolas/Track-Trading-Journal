import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CreateTagInput, UpdateTagInput } from '@trackdailytrade/shared';
import { PrismaService } from '../prisma/prisma.service';
import { DefaultUserService } from '../common/default-user.service';

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly defaultUser: DefaultUserService,
  ) {}

  async findAll(userId?: string) {
    const resolvedUserId = userId ?? (await this.defaultUser.getDefaultUser()).id;
    const tags = await this.prisma.tag.findMany({
      where: { userId: resolvedUserId },
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: { trades: true },
        },
      },
    });

    return tags.map((tag) => ({
      id: tag.id,
      name: tag.name,
      color: tag.color,
      tradeCount: tag._count.trades,
      createdAt: tag.createdAt.toISOString(),
    }));
  }

  async create(input: CreateTagInput, userId?: string) {
    const resolvedUserId = userId ?? (await this.defaultUser.getDefaultUser()).id;

    try {
      const tag = await this.prisma.tag.create({
        data: {
          userId: resolvedUserId,
          name: input.name,
          color: input.color,
        },
      });
      return {
        id: tag.id,
        name: tag.name,
        color: tag.color,
        tradeCount: 0,
        createdAt: tag.createdAt.toISOString(),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Tag "${input.name}" already exists`);
      }
      throw err;
    }
  }

  async update(id: string, input: UpdateTagInput, userId?: string) {
    const existing = await this.prisma.tag.findUnique({ where: { id } });
    if (!existing || (userId && existing.userId !== userId)) {
      throw new NotFoundException(`Tag ${id} not found`);
    }

    try {
      const updated = await this.prisma.tag.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
        },
      });
      return {
        id: updated.id,
        name: updated.name,
        color: updated.color,
        createdAt: updated.createdAt.toISOString(),
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`Tag "${input.name}" already exists`);
      }
      throw err;
    }
  }

  async remove(id: string, userId?: string) {
    const existing = await this.prisma.tag.findUnique({ where: { id } });
    if (!existing || (userId && existing.userId !== userId)) {
      throw new NotFoundException(`Tag ${id} not found`);
    }
    await this.prisma.tag.delete({ where: { id } });
    return { deleted: true, id };
  }
}
