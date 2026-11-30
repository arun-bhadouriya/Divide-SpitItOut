package com.divide.api.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final JavaMailSender mailSender;
    private final String mailUsername;
    private final String fromAddress;

    public EmailService(
            ObjectProvider<JavaMailSender> mailSenderProvider,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${app.mail.from:no-reply@divide.app}") String fromAddress
    ) {
        this.mailSender = mailSenderProvider.getIfAvailable();
        this.mailUsername = mailUsername;
        this.fromAddress = fromAddress;
    }

    public boolean sendGroupInvite(String toEmail, String inviterName, String groupName, String inviteUrl) {
        String subject = inviterName + " invited you to join \"" + groupName + "\" on Divide";
        String body = """
                Hi there,

                %s invited you to join the group "%s" on Divide to split expenses together.

                Accept your invitation here:
                %s

                This invite link expires in 7 days.
                """.formatted(inviterName, groupName, inviteUrl);

        if (mailSender == null || mailUsername == null || mailUsername.isBlank()) {
            log.info("[DEV EMAIL] SMTP not configured. Would send invite to={} | subject=\"{}\" | link={}",
                    toEmail, subject, inviteUrl);
            return false;
        }

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(toEmail);
        message.setSubject(subject);
        message.setText(body);
        mailSender.send(message);
        log.info("Sent group invite email to={} for group=\"{}\"", toEmail, groupName);
        return true;
    }

    public boolean sendPasswordReset(String toEmail, String userName, String resetUrl, String code) {
        String subject = "Reset your Divide password";
        String greeting = (userName != null && !userName.isBlank()) ? userName.trim() : "there";
        String body = """
                Hi %s,

                We received a request to reset your Divide password.

                Your 6-digit verification code (for the mobile app or web):
                %s

                Or reset directly via link:
                %s

                This code and link expire in 15 minutes. If you didn't request this, you can safely ignore this email.
                """.formatted(greeting, code, resetUrl);

        if (mailSender == null || mailUsername == null || mailUsername.isBlank()) {
            log.info("[DEV EMAIL] SMTP not configured. Password reset for={} | code={} | link={}",
                    toEmail, code, resetUrl);
            return false;
        }

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromAddress);
        message.setTo(toEmail);
        message.setSubject(subject);
        message.setText(body);
        mailSender.send(message);
        log.info("Sent password reset email to={}", toEmail);
        return true;
    }
}
