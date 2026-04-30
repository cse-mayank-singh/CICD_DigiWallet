package com.loyaltyService.auth_service.service.impl;

import com.loyaltyService.auth_service.exception.AuthException;
import com.loyaltyService.auth_service.model.OtpStore;
import com.loyaltyService.auth_service.service.OtpService;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class OtpServiceImpl implements OtpService {

    private final RedisTemplate<String, Object> redisTemplate;

    @Value("${otp.expiry-minutes:5}")
    private int otpExpiryMinutes;

    @Value("${otp.length:6}")
    private int otpLength;

    @Value("${otp.max-attempts:5}")
    private int maxAttempts;

    @Value("${otp.rate-limit.capacity:3}")
    private int rateLimitCapacity;

    @Value("${otp.rate-limit.window-minutes:10}")
    private int rateLimitWindow;

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    // =========================
    // GENERATE OTP
    // =========================
    @Override
    public String generateAndSaveOtpForEmail(String email, OtpStore.OtpType type) {

        enforceRateLimit(email, type);

        String otp = generateOtp();

        String otpKey = buildOtpKey(email, type);

        redisTemplate.opsForValue().set(
                otpKey,
                otp,
                otpExpiryMinutes,
                TimeUnit.MINUTES
        );

        log.info("OTP generated for {}", email);

        return otp;
    }

    // =========================
    // VERIFY OTP
    // =========================
    @Override
    public void verifyEmailOtp(String email, String otp, OtpStore.OtpType type) {

        String otpKey = buildOtpKey(email, type);
        String attemptsKey = buildAttemptsKey(email, type);

        Object storedOtpValue = redisTemplate.opsForValue().get(otpKey);
        String storedOtp = storedOtpValue == null ? null : String.valueOf(storedOtpValue);

        if (storedOtp == null) {
            throw new AuthException("OTP expired or not found", HttpStatus.GONE);
        }

        Object attemptsValue = redisTemplate.opsForValue().get(attemptsKey);
        Long attempts = toLongValue(attemptsValue);

        if (attempts != null && attempts >= maxAttempts) {
            redisTemplate.delete(otpKey);
            throw new AuthException("Too many failed attempts. OTP blocked.", HttpStatus.TOO_MANY_REQUESTS);
        }

        if (!storedOtp.equals(otp)) {

            Long newAttempts = redisTemplate.opsForValue().increment(attemptsKey);

            if (newAttempts == 1) {
                redisTemplate.expire(attemptsKey, otpExpiryMinutes, TimeUnit.MINUTES);
            }

            throw new AuthException("Invalid OTP", HttpStatus.BAD_REQUEST);
        }

        // SUCCESS → cleanup
        redisTemplate.delete(otpKey);
        redisTemplate.delete(attemptsKey);

        log.info("OTP verified successfully for {}", email);
    }

    // =========================
    // RATE LIMITING
    // =========================
    private void enforceRateLimit(String email, OtpStore.OtpType type) {

        String key = "otp:rate:" + type + ":" + email;

        Long count = redisTemplate.opsForValue().increment(key);

        if (count == 1) {
            redisTemplate.expire(key, rateLimitWindow, TimeUnit.MINUTES);
        }

        if (count > rateLimitCapacity) {
            throw new AuthException(
                    "Too many OTP requests. Try again later.",
                    HttpStatus.TOO_MANY_REQUESTS
            );
        }
    }

    // =========================
    // UTILS
    // =========================
    private String generateOtp() {
        int max = (int) Math.pow(10, otpLength);
        int min = (int) Math.pow(10, otpLength - 1);
        return String.valueOf(min + SECURE_RANDOM.nextInt(max - min));
    }

    private String buildOtpKey(String email, OtpStore.OtpType type) {
        return "otp:" + type + ":" + email;
    }

    private String buildAttemptsKey(String email, OtpStore.OtpType type) {
        return "otp:attempts:" + type + ":" + email;
    }

    private Long toLongValue(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.longValue();
        }
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (NumberFormatException ex) {
            log.warn("Ignoring non-numeric Redis value for OTP attempts: {}", value);
            return null;
        }
    }

    @Override
    public int getOtpExpiryMinutes() {
        return otpExpiryMinutes;
    }
}
