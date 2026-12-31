import { Global, Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminController } from './admin/admin.controller.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { BusinessesController } from './businesses/businesses.controller.js';
import { BlockchainController, TransactionTracker } from './chain/blockchain.controller.js';
import { ChainService } from './chain/chain.service.js';
import { IndexerService } from './chain/indexer.service.js';
import { ProjectorService } from './chain/projector.service.js';
import { RemindersService } from './chain/reminders.service.js';
import { ErrorFilter } from './common/http.js';
import { AuditInterceptor, IdempotencyInterceptor } from './common/interceptors.js';
import { AppConfig } from './config.js';
import { DisputesController } from './disputes/disputes.controller.js';
import { EscrowController } from './escrow/escrow.controller.js';
import { FilesController } from './files/files.controller.js';
import { FilesService } from './files/files.service.js';
import { HealthController } from './health/health.controller.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { ProductsController } from './products/products.controller.js';
import { ReputationController } from './reputation/reputation.controller.js';
import { ShipmentsController } from './shipments/shipments.controller.js';
import { StorageService } from './storage/storage.service.js';
import { TradesController } from './trades/trades.controller.js';
import { TradesService } from './trades/trades.service.js';
import { UsersController } from './users/users.controller.js';
import { VerificationController } from './verification/verification.controller.js';

@Global()
@Module({ providers: [PrismaService, StorageService], exports: [PrismaService, StorageService] })
class InfrastructureModule {}

@Module({ providers: [NotificationsService], controllers: [NotificationsController], exports: [NotificationsService] })
export class NotificationsModule {}

@Module({
  imports: [NotificationsModule],
  providers: [ChainService, ProjectorService, IndexerService, TransactionTracker, RemindersService],
  controllers: [BlockchainController],
  exports: [ChainService, IndexerService],
})
export class BlockchainModule {}

@Module({
  imports: [BlockchainModule],
  providers: [AuthService],
  controllers: [AuthController],
  exports: [AuthService],
})
export class AuthenticationModule {}

@Module({ controllers: [UsersController] })
export class UsersModule {}

@Module({ controllers: [BusinessesController] })
export class BusinessesModule {}

@Module({ controllers: [ProductsController] })
export class ProductsModule {}

@Module({ providers: [FilesService], controllers: [FilesController], exports: [FilesService] })
export class FilesModule {}

@Module({
  imports: [BlockchainModule, FilesModule, NotificationsModule],
  providers: [TradesService],
  controllers: [TradesController],
  exports: [TradesService],
})
export class TradesModule {}

@Module({ imports: [BlockchainModule, TradesModule], controllers: [EscrowController] })
export class EscrowModule {}

@Module({ imports: [TradesModule, NotificationsModule], controllers: [ShipmentsController] })
export class ShipmentsModule {}

@Module({ imports: [BlockchainModule], controllers: [VerificationController] })
export class VerificationModule {}

@Module({ controllers: [DisputesController] })
export class DisputesModule {}

@Module({ controllers: [ReputationController] })
export class ReputationModule {}

@Module({ controllers: [AnalyticsController] })
export class AnalyticsModule {}

@Module({ imports: [BlockchainModule, NotificationsModule], controllers: [AdminController, HealthController] })
export class AdminModule {}

@Module({})
export class AppModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        { module: ConfigModule, global: true, providers: [{ provide: AppConfig, useValue: config }], exports: [AppConfig] },
        InfrastructureModule,
        ScheduleModule.forRoot(),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: config.env.RATE_LIMIT_PER_MINUTE }]),
        AuthenticationModule,
        UsersModule,
        BusinessesModule,
        ProductsModule,
        FilesModule,
        TradesModule,
        EscrowModule,
        ShipmentsModule,
        VerificationModule,
        DisputesModule,
        ReputationModule,
        NotificationsModule,
        BlockchainModule,
        AnalyticsModule,
        AdminModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
      ],
    };
  }
}

@Module({})
class ConfigModule {}
